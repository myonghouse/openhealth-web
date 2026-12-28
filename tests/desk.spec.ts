import { expect, test } from "@playwright/test";
import {
  activeCharges,
  deskActions,
  refundablePayments,
  validDeskFields,
  type DeskEvent,
  type DeskVisit,
} from "../src/emr/deskModel";

const visit: DeskVisit = {
  visitId: "visit",
  serviceDate: "2026-12-28",
  stage: "WAITING",
  insurance: "UNSET",
  claim: "NONE",
  gross: 0,
  patientDue: 0,
  benefit: 0,
  nonCovered: 0,
  paid: 0,
  balance: 0,
  receiptId: "",
};

test("desk gates visit stages and settled prepared closing", () => {
  expect(deskActions(visit)).toEqual(["START", "CANCEL"]);
  expect(deskActions({ ...visit, stage: "IN_VISIT" })).toEqual([
    "COVERAGE",
    "CHARGE",
    "VOID",
    "FINISH",
  ]);
  const checkout = { ...visit, stage: "CHECKOUT", gross: 100, benefit: 100 };
  expect(deskActions(checkout)).toContain("RECEIPT");
  expect(deskActions(checkout)).not.toContain("PREPARE");
  expect(deskActions(checkout)).not.toContain("PAYMENT");
  expect(deskActions({ ...checkout, claim: "REVIEWED" })).toContain("PREPARE");
  expect(deskActions({ ...checkout, claim: "RETURNED" })).toContain("REVIEW");
  expect(deskActions(checkout)).not.toContain("CLOSE");
  expect(deskActions({ ...checkout, claim: "PREPARED_LOCAL" })).toContain(
    "CLOSE",
  );
  expect(deskActions({ ...checkout, benefit: 0 })).toContain("CLOSE");
  expect(
    deskActions({ ...checkout, balance: 1, claim: "PREPARED_LOCAL" }),
  ).not.toContain("CLOSE");
  expect(deskActions({ ...checkout, balance: 1 })).not.toContain("RECEIPT");
  expect(deskActions({ ...visit, stage: "CLOSED" })).toEqual(["REOPEN"]);
  expect(deskActions({ ...visit, stage: "CANCELLED" })).toEqual([]);
});

test("desk validates calendar dates, required reasons, coverage and int32 line totals", () => {
  expect(
    validDeskFields("OPEN", {
      serviceDate: "2026-02-29",
      department: "a",
      clinician: "b",
    }),
  ).toBe(false);
  expect(
    validDeskFields("OPEN", {
      serviceDate: "2028-02-29",
      department: "a",
      clinician: "b",
    }),
  ).toBe(true);
  for (const operation of ["CANCEL", "REOPEN", "RETURN"] as const)
    expect(validDeskFields(operation, { reason: " " })).toBe(false);
  expect(validDeskFields("COVERAGE", { plan: "UNSET", reference: "r" })).toBe(
    false,
  );
  expect(validDeskFields("COVERAGE", { plan: "NHIS", reference: "r" })).toBe(
    true,
  );
  const line = {
    code: "c",
    label: "l",
    quantity: "2",
    unitPrice: "100",
    benefit: "120",
    nonCovered: "30",
  };
  expect(validDeskFields("CHARGE", line)).toBe(true);
  expect(validDeskFields("CHARGE", { ...line, benefit: "171" })).toBe(false);
  expect(validDeskFields("CHARGE", { ...line, unitPrice: "2147483647" })).toBe(
    false,
  );
  expect(validDeskFields("CHARGE", { ...line, quantity: "1.5" })).toBe(false);
  expect(
    validDeskFields("PAYMENT", { amount: "2147483647", method: "CARD" }),
  ).toBe(true);
  expect(
    validDeskFields("PAYMENT", { amount: "2147483648", method: "CARD" }),
  ).toBe(false);
  expect(validDeskFields("PAYMENT", { amount: "0", method: "CASH" })).toBe(
    false,
  );
  expect(validDeskFields("PAYMENT", { amount: "1", method: "OTHER" })).toBe(
    false,
  );
});

test("receipt excludes voided charges and refund selector tracks remaining original payments", () => {
  const event = (
    requestId: string,
    operation: string,
    fields: Record<string, string>,
    visitId = "visit",
  ): DeskEvent => ({
    requestId,
    operation,
    fields,
    visitId,
    version: 1,
    actor: "staff",
    recordedAt: "2026-12-28T00:00:00Z",
  });
  const events = [
    event("charge1", "CHARGE", { label: "voided" }),
    event("charge2", "CHARGE", { label: "retained" }),
    event("void", "VOID", { targetId: "charge1", reason: "correction" }),
    event("pay", "PAYMENT", { amount: "100" }),
    event("refund", "REFUND", { targetId: "pay", amount: "40" }),
    event(
      "other",
      "REFUND",
      { targetId: "pay", amount: "50" },
      "another-visit",
    ),
  ];
  expect(activeCharges(events, "visit").map((e) => e.requestId)).toEqual([
    "charge2",
  ]);
  expect(refundablePayments(events, "visit").map((p) => p.remaining)).toEqual([
    60,
  ]);
  expect(
    refundablePayments(
      [
        ...events,
        event("refund2", "REFUND", { targetId: "pay", amount: "60" }),
      ],
      "visit",
    ),
  ).toEqual([]);
});

import { validDeskHistory } from "../src/emr/deskModel";
const key = (i: number) =>
  "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
const opened = {
  serviceDate: visit.serviceDate,
  department: "General",
  clinician: "A",
  appointmentId: key(9),
};
function history(ops: string[], stage: string) {
  const events = ops.map((operation, i): DeskEvent => ({
    visitId: key(1),
    requestId: key(10 + i),
    version: i + 1,
    operation,
    actor: "desk",
    recordedAt: "2026-12-28T09:00:00Z",
    fields:
      operation === "OPEN"
        ? opened
        : operation === "CANCEL"
          ? { reason: "withdrawn" }
          : {},
  }));
  return {
    patientId: "p",
    payerId: "q",
    version: ops.length,
    events,
    visits: [{ ...visit, visitId: key(1), stage }],
  };
}
test("01 check-in binds event to the original command and unique visit", () => {
  const chart = history(["OPEN"], "WAITING");
  const command = {
    ...chart.events[0],
    operation: "OPEN" as const,
    expectedVersion: 0,
  };
  expect(validDeskHistory(chart, command)).toBe(true);
  expect(validDeskHistory(chart, { ...command, requestId: key(33) })).toBe(
    false,
  );
  expect(
    validDeskHistory(chart, {
      ...command,
      fields: { ...opened, department: "other" },
    }),
  ).toBe(false);
  expect(
    validDeskHistory({ ...chart, visits: [...chart.visits, ...chart.visits] }),
  ).toBe(false);
  expect(validDeskFields("OPEN", { ...opened, appointmentId: "abc" })).toBe(
    false,
  );
  const duplicate = history(["OPEN", "OPEN"], "WAITING");
  duplicate.events[1].visitId = key(2);
  duplicate.visits.push({ ...duplicate.visits[0], visitId: key(2) });
  expect(validDeskHistory(duplicate)).toBe(false);
});
test("02 replay rejects bypass, stale cancellation, duplicate ids and false stages", () => {
  expect(
    validDeskHistory(history(["OPEN", "START", "FINISH"], "CHECKOUT")),
  ).toBe(true);
  expect(validDeskHistory(history(["OPEN", "CANCEL"], "CANCELLED"))).toBe(true);
  expect(
    validDeskHistory(history(["OPEN", "CANCEL", "START"], "IN_VISIT")),
  ).toBe(false);
  expect(validDeskHistory(history(["OPEN", "FINISH"], "CHECKOUT"))).toBe(false);
  expect(validDeskHistory(history(["OPEN", "START"], "WAITING"))).toBe(false);
  const chart = history(["OPEN", "START"], "IN_VISIT");
  chart.events[1].requestId = chart.events[0].requestId;
  expect(validDeskHistory(chart)).toBe(false);
});

function ledger() {
  const chart = history(
    [
      "OPEN",
      "START",
      "COVERAGE",
      "CHARGE",
      "FINISH",
      "PAYMENT",
      "RECEIPT",
      "REVIEW",
      "PREPARE",
      "CLOSE",
      "REOPEN",
      "REFUND",
    ],
    "CHECKOUT",
  );
  const e = chart.events;
  e[2].fields = { plan: "NHIS", reference: "ref" };
  e[3].fields = {
    quantity: "2",
    unitPrice: "100",
    benefit: "80",
    nonCovered: "20",
    code: "x",
    label: "fee",
  };
  e[5].fields = { method: "CARD", amount: "120" };
  e[7].fields = { diagnosis: "d", documentRef: "doc" };
  e[10].fields = { reason: "correction" };
  e[11].fields = { targetId: e[5].requestId, amount: "40", reason: "return" };
  e[11].recordedAt = "2026-12-28T15:00:00Z";
  Object.assign(chart.visits[0], {
    insurance: "NHIS",
    gross: 200,
    patientDue: 120,
    paid: 80,
    balance: 40,
    benefit: 80,
    nonCovered: 20,
  });
  return {
    ...chart,
    days: [
      {
        date: "2026-12-28",
        gross: "200",
        patientDue: "120",
        benefit: "80",
        balance: "40",
        netByMethod: { CARD: "120" },
      },
      {
        date: "2026-12-29",
        gross: "0",
        patientDue: "0",
        benefit: "0",
        balance: "0",
        netByMethod: { CARD: "-40" },
      },
    ],
  };
}
test("03–12 reject inconsistent financial projections and invalid transitions", () => {
  expect(validDeskHistory(ledger())).toBe(true);
  const cases: Array<(c: ReturnType<typeof ledger>) => void> = [
    (c) => (c.events[2].fields.plan = "SELF"),
    (c) => c.visits[0].gross++,
    (c) =>
      Object.assign(c.events[11], {
        operation: "VOID",
        fields: { reason: "x", targetId: c.events[3].requestId },
      }),
    (c) => (c.events[5].fields.amount = "121"),
    (c) => (c.events[11].fields.amount = "121"),
    (c) => (c.visits[0].receiptId = c.events[6].requestId),
    (c) => (c.visits[0].claim = "REVIEWED"),
    (c) => Object.assign(c.events[7], { operation: "PREPARE", fields: {} }),
    (c) => Object.assign(c.events[10], { operation: "CLOSE", fields: {} }),
    (c) => (c.days[1].netByMethod.CARD = "40"),
  ];
  for (const [i, change] of cases.entries()) {
    const c = ledger();
    change(c);
    expect(validDeskHistory(c), String(i + 3)).toBe(false);
  }
});
