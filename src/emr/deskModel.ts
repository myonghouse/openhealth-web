export type DeskVisit = {
  visitId: string;
  serviceDate: string;
  stage: string;
  insurance: string;
  claim: string;
  gross: number;
  patientDue: number;
  benefit: number;
  nonCovered: number;
  paid: number;
  balance: number;
  receiptId?: string;
};
export type DeskEvent = {
  requestId: string;
  visitId: string;
  version: number;
  operation: string;
  fields: Record<string, string>;
  actor: string;
  recordedAt: string;
};
export type DeskChart = {
  days?: {
    date: string;
    gross: string;
    patientDue: string;
    benefit: string;
    balance: string;
    netByMethod: Record<string, string>;
  }[];
  patientId: string;
  payerId: string;
  version: number;
  visits: DeskVisit[];
  events: DeskEvent[];
};
export const deskFields = {
  OPEN: ["serviceDate", "department", "clinician", "appointmentId"],
  START: [],
  FINISH: [],
  CLOSE: [],
  REOPEN: ["reason"],
  CANCEL: ["reason"],
  COVERAGE: ["plan", "reference"],
  CHARGE: ["code", "label", "quantity", "unitPrice", "benefit", "nonCovered"],
  VOID: ["targetId", "reason"],
  PAYMENT: ["amount", "method"],
  REFUND: ["targetId", "amount", "reason"],
  RECEIPT: [],
  REVIEW: ["diagnosis", "documentRef"],
  PREPARE: [],
  RETURN: ["reason"],
} as const;
export type DeskOperation = keyof typeof deskFields;
const int32 = (value: string, positive = false) =>
  /^\d{1,10}$/.test(value) &&
  Number(value) <= 2147483647 &&
  (!positive || Number(value) > 0);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function validDeskFields(
  operation: DeskOperation,
  fields: Record<string, string>,
) {
  if (
    deskFields[operation].some(
      (key) => key !== "appointmentId" && !fields[key]?.trim(),
    )
  )
    return false;
  if (operation === "OPEN")
    return (
      (!fields.appointmentId || uuid.test(fields.appointmentId)) &&
      /^\d{4}-\d{2}-\d{2}$/.test(fields.serviceDate) &&
      Number.isFinite(Date.parse(fields.serviceDate)) &&
      new Date(fields.serviceDate).toISOString().slice(0, 10) ===
        fields.serviceDate
    );
  if (operation === "COVERAGE")
    return ["NHIS", "MEDICAL_AID", "PRIVATE", "SELF"].includes(fields.plan);
  if (operation === "PAYMENT" || operation === "REFUND")
    return (
      int32(fields.amount, true) &&
      (operation !== "PAYMENT" ||
        ["CASH", "CARD", "TRANSFER"].includes(fields.method))
    );
  if (operation === "CHARGE") {
    if (
      !["quantity", "unitPrice", "benefit", "nonCovered"].every((key) =>
        int32(fields[key], key === "quantity" || key === "unitPrice"),
      )
    )
      return false;
    const gross = Number(fields.quantity) * Number(fields.unitPrice);
    return (
      gross <= 2147483647 &&
      Number(fields.benefit) + Number(fields.nonCovered) <= gross
    );
  }
  return true;
}
export function deskActions(visit: DeskVisit): DeskOperation[] {
  if (visit.stage === "WAITING") return ["START", "CANCEL"];
  if (visit.stage === "CLOSED") return ["REOPEN"];
  if (visit.stage === "IN_VISIT")
    return ["COVERAGE", "CHARGE", "VOID", "FINISH"];
  if (visit.stage !== "CHECKOUT") return [];
  const actions: DeskOperation[] = ["COVERAGE", "CHARGE", "VOID"];
  if (visit.balance > 0) actions.push("PAYMENT");
  if (visit.paid > 0) actions.push("REFUND");
  if (visit.benefit > 0 && ["NONE", "RETURNED"].includes(visit.claim))
    actions.push("REVIEW");
  if (visit.claim === "REVIEWED") actions.push("PREPARE");
  if (["REVIEWED", "PREPARED_LOCAL"].includes(visit.claim))
    actions.push("RETURN");
  if (visit.balance === 0) {
    if (visit.gross > 0) actions.push("RECEIPT");
    if (visit.benefit === 0 || visit.claim === "PREPARED_LOCAL")
      actions.push("CLOSE");
  }
  return actions;
}
export function activeCharges(events: DeskEvent[], visitId: string) {
  const voided = new Set(
    events
      .filter((e) => e.visitId === visitId && e.operation === "VOID")
      .map((e) => e.fields.targetId),
  );
  return events.filter(
    (e) =>
      e.visitId === visitId &&
      e.operation === "CHARGE" &&
      !voided.has(e.requestId),
  );
}
export function refundablePayments(events: DeskEvent[], visitId: string) {
  return events
    .filter((e) => e.visitId === visitId && e.operation === "PAYMENT")
    .map((event) => ({
      event,
      remaining:
        Number(event.fields.amount) -
        events
          .filter(
            (e) =>
              e.visitId === visitId &&
              e.operation === "REFUND" &&
              e.fields.targetId === event.requestId,
          )
          .reduce((sum, e) => sum + Number(e.fields.amount), 0),
    }))
    .filter((p) => p.remaining > 0);
}

export type DeskAppend = Pick<DeskEvent, "visitId" | "requestId" | "fields"> & {
  operation: DeskOperation;
  expectedVersion: number;
};

export function validDeskHistory(chart: DeskChart, command?: DeskAppend) {
  if (chart.version !== chart.events.length) return false;
  if (command) {
    const e = chart.events[command.expectedVersion];
    if (
      !e ||
      e.requestId !== command.requestId ||
      e.visitId !== command.visitId ||
      e.operation !== command.operation ||
      Object.keys(command.fields).length !== Object.keys(e.fields).length ||
      Object.entries(command.fields).some(
        ([k, v]) =>
          e.fields[k] !==
          (k === "targetId" || k === "appointmentId"
            ? v.toLowerCase()
            : v.trim()),
      )
    )
      return false;
  }
  const visits = new Map(chart.visits.map((v) => [v.visitId, v]));
  if (visits.size !== chart.visits.length) return false;
  const totals = new Map<string, VisitTotals>();
  const days = new Map<string, Day>();
  const stages = new Map<string, string>();
  const ids = new Set<string>();
  const bookings = new Set<string>();
  const linked = new Map<string, string>();
  for (const [i, e] of chart.events.entries()) {
    const id = e.visitId,
      v = visits.get(id),
      op = e.operation as DeskOperation;
    if (
      !v ||
      !uuid.test(id) ||
      !uuid.test(e.requestId) ||
      ids.has(e.requestId.toLowerCase()) ||
      e.version !== i + 1 ||
      !Object.hasOwn(deskFields, op) ||
      Object.keys(e.fields).some(
        (k) => !(deskFields[op] as readonly string[]).includes(k),
      ) ||
      !validDeskFields(op, e.fields)
    )
      return false;
    ids.add(e.requestId.toLowerCase());
    const total = totals.get(id) ?? new VisitTotals();
    if (!total.apply(e, days)) return false;
    totals.set(id, total);
    const stage = stages.get(id);
    if (op === "OPEN") {
      if (stage || v.serviceDate !== e.fields.serviceDate) return false;
      const key = e.fields.appointmentId?.toLowerCase();
      if (key) {
        if (bookings.has(key)) return false;
        linked.set(id, key);
        bookings.add(key);
      }
      stages.set(id, "WAITING");
    } else if (op === "START" && stage === "WAITING")
      stages.set(id, "IN_VISIT");
    else if (op === "CANCEL" && stage === "WAITING") {
      bookings.delete(linked.get(id) ?? "");
      stages.set(id, "CANCELLED");
    } else if (op === "FINISH" && stage === "IN_VISIT")
      stages.set(id, "CHECKOUT");
    else if (op === "CLOSE" && stage === "CHECKOUT") stages.set(id, "CLOSED");
    else if (op === "REOPEN" && stage === "CLOSED") stages.set(id, "CHECKOUT");
    else if (
      ["COVERAGE", "CHARGE", "VOID"].includes(op)
        ? stage !== "IN_VISIT" && stage !== "CHECKOUT"
        : ![
            "PAYMENT",
            "REFUND",
            "RECEIPT",
            "REVIEW",
            "PREPARE",
            "RETURN",
          ].includes(op) || stage !== "CHECKOUT"
    )
      return false;
  }
  for (const v of chart.visits) {
    if (stages.get(v.visitId) !== v.stage || !totals.get(v.visitId)?.matches(v))
      return false;
    if (v.stage === "CANCELLED") continue;
    const d = day(days, v.serviceDate);
    for (const k of ["gross", "benefit", "patientDue", "balance"] as const)
      d[k] += BigInt(v[k]);
  }
  if (chart.days === undefined) return true;
  if (!Array.isArray(chart.days) || days.size !== chart.days.length)
    return false;
  for (const row of chart.days) {
    const d = days.get(row?.date);
    if (
      !d ||
      !row.netByMethod ||
      typeof row.netByMethod !== "object" ||
      Array.isArray(row.netByMethod) ||
      !["gross", "benefit", "patientDue", "balance"].every(
        (k) => String(d[k as keyof Day]) === row[k as keyof typeof row],
      ) ||
      Object.keys(row.netByMethod).length !== d.net.size ||
      [...d.net].some(
        ([method, value]) => row.netByMethod[method] !== String(value),
      )
    )
      return false;
    days.delete(row.date);
  }
  return true;
}

type Day = {
  gross: bigint;
  benefit: bigint;
  patientDue: bigint;
  balance: bigint;
  net: Map<string, bigint>;
};
function day(days: Map<string, Day>, date: string) {
  let d = days.get(date);
  if (!d) {
    d = { gross: 0n, benefit: 0n, patientDue: 0n, balance: 0n, net: new Map() };
    days.set(date, d);
  }
  return d;
}
const seoul = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" });
class VisitTotals {
  plan = "UNSET";
  claim = "NONE";
  receipt = "";
  gross = 0;
  benefit = 0;
  nonCovered = 0;
  paid = 0;
  lines = new Map<
    string,
    { gross: number; benefit: number; nonCovered: number }
  >();
  payments = new Map<string, { method: string; remaining: number }>();
  get balance() {
    return this.gross - this.benefit - this.paid;
  }
  apply(e: DeskEvent, days: Map<string, Day>) {
    const f = e.fields;
    switch (e.operation) {
      case "COVERAGE":
        if (this.benefit && f.plan !== this.plan) return false;
        this.plan = f.plan;
        break;
      case "CHARGE": {
        const gross = Number(f.quantity) * Number(f.unitPrice),
          benefit = Number(f.benefit),
          nonCovered = Number(f.nonCovered);
        if (
          this.plan === "UNSET" ||
          (this.plan === "SELF" && benefit) ||
          this.gross + gross > 2147483647
        )
          return false;
        this.lines.set(e.requestId, { gross, benefit, nonCovered });
        this.gross += gross;
        this.benefit += benefit;
        this.nonCovered += nonCovered;
        break;
      }
      case "VOID": {
        const line = this.lines.get(f.targetId);
        if (!line || this.balance < line.gross - line.benefit) return false;
        this.lines.delete(f.targetId);
        this.gross -= line.gross;
        this.benefit -= line.benefit;
        this.nonCovered -= line.nonCovered;
        break;
      }
      case "PAYMENT":
      case "REFUND": {
        const value = Number(f.amount);
        let method = f.method;
        const refund = e.operation === "REFUND";
        if (refund) {
          const p = this.payments.get(f.targetId);
          if (!p || p.remaining < value) return false;
          p.remaining -= value;
          method = p.method;
        } else {
          if (value > this.balance) return false;
          this.payments.set(e.requestId, { method, remaining: value });
        }
        const delta = refund ? -value : value;
        this.paid += delta;
        const timestamp = Date.parse(e.recordedAt);
        if (
          !Number.isFinite(timestamp) ||
          !/(Z|[+-]\d\d:\d\d)$/.test(e.recordedAt)
        )
          return false;
        const net = day(days, seoul.format(timestamp)).net;
        net.set(method, (net.get(method) ?? 0n) + BigInt(delta));
        break;
      }
      case "RECEIPT":
        if (this.balance !== 0 || !this.gross) return false;
        this.receipt = e.requestId;
        return true;
      case "REVIEW":
        if (!this.benefit || !["NONE", "RETURNED"].includes(this.claim))
          return false;
        this.claim = "REVIEWED";
        return true;
      case "PREPARE":
        if (this.claim !== "REVIEWED") return false;
        this.claim = "PREPARED_LOCAL";
        return true;
      case "RETURN":
        if (!["REVIEWED", "PREPARED_LOCAL"].includes(this.claim)) return false;
        this.claim = "RETURNED";
        return true;
      case "CLOSE":
        return (
          this.balance === 0 &&
          (!this.benefit || this.claim === "PREPARED_LOCAL")
        );
      default:
        return true;
    }
    this.claim = "NONE";
    this.receipt = "";
    return true;
  }
  matches(v: DeskVisit) {
    return (
      this.plan === v.insurance &&
      this.claim === v.claim &&
      this.receipt === (v.receiptId ?? "") &&
      this.gross === v.gross &&
      this.benefit === v.benefit &&
      this.nonCovered === v.nonCovered &&
      this.paid === v.paid &&
      this.gross - this.benefit === v.patientDue &&
      this.balance === v.balance
    );
  }
}
