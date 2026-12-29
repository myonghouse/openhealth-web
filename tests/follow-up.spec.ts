import { test, expect } from "@playwright/test";
import { create } from "@bufbuild/protobuf";
import {
  FollowUpListSchema,
  FollowUpTaskSchema,
  FollowUpChange_Action as A,
  FollowUpTask_State as S,
  BodyPanelSchema,
  ReportSchema,
  ReportListSchema,
} from "../src/emr/clinic_pb";
import {
  clinicDate,
  validateList,
  applyChange,
  makeChange,
  totals,
} from "../src/emr/followUpModel";
import {
  currentPanel,
  currentReport,
  unique,
  readImaging,
  readReportPage,
  readStudyPage,
} from "../src/emr/clinicCollections";
import { trendIndex, comparable } from "../src/emr/trends/trendIndex";
import { clinicClients } from "../src/emr/clinicRpc";
const source = {
  patientId: "p",
  recordId: "a",
  kind: 2,
  version: 3,
  acknowledged: true,
};
const fields = {
  dueDate: "2026-12-27",
  assignee: "team",
  reason: "",
  visitId: "",
};
const list = create(FollowUpListSchema, {
  patientId: "p",
  clinicDate: "2026-12-28",
  sources: [source],
});
const task = create(FollowUpTaskSchema, {
  patientId: "p",
  taskId: "t",
  eligibleVisits: [{ patientId: "p", visitId: "v", visitDate: "2026-12-28" }],
  version: 1,
  source,
  state: S.OPEN,
  ...fields,
});
test("clinic date, scope, revision and closure guards", () => {
  expect(clinicDate("2026-02-29")).toBeFalsy();
  expect(clinicDate("2024-02-29")).toBeTruthy();
  expect(() => validateList(list, "other")).toThrow();
  expect(() =>
    validateList({ ...list, sources: [...list.sources, ...list.sources] }, "p"),
  ).toThrow();
  const origin = list.sources[0];
  const cmd = makeChange(origin, undefined, A.SCHEDULE, fields);
  expect(() =>
    applyChange(list, cmd, { ...task, patientId: "other" }),
  ).toThrow();
  expect(() => applyChange({ ...list, sources: [] }, cmd, task)).toThrow();
  const open = applyChange(list, cmd, task);
  const cancellation = makeChange(origin, task, A.CANCEL, {
    ...fields,
    reason: "changed",
  });
  expect(() =>
    applyChange(open, cancellation, {
      ...task,
      version: 2,
      reason: "another",
      eligibleVisits: [],
      state: S.CANCELLED,
    }),
  ).toThrow();
  expect(() =>
    validateList(
      { ...open, tasks: [{ ...task, visitId: "already-closed" }] },
      "p",
    ),
  ).toThrow();
  const cancelled = applyChange(open, cancellation, {
    ...task,
    version: 2,
    reason: "changed",
    eligibleVisits: [],
    state: S.CANCELLED,
  });
  expect(totals(cancelled).late).toBe(0);
  expect(() =>
    applyChange(cancelled, cancellation, {
      ...task,
      version: 3,
      reason: "changed",
      eligibleVisits: [],
      state: S.CANCELLED,
    }),
  ).toThrow();
  expect(totals(open)).toEqual({ pending: 0, unsent: 1, late: 1 });
  expect(() => applyChange(open, cmd, task)).toThrow();
  for (const act of [A.RESCHEDULE, A.CANCEL, A.COMPLETE])
    expect(() => makeChange(origin, task, act, fields)).toThrow();
  const [v] = task.eligibleVisits;
  for (const eligibleVisits of [
    [v, v],
    [{ ...v, patientId: "other" }],
    [{ ...v, visitDate: "2026-02-30" }],
  ]) {
    expect(() =>
      validateList({ ...open, tasks: [{ ...task, eligibleVisits }] }, "p"),
    ).toThrow();
  }
  expect(() =>
    makeChange(origin, { ...task, eligibleVisits: [] }, A.COMPLETE, {
      ...fields,
      visitId: "v",
    }),
  ).toThrow();
  const done = makeChange(origin, task, A.COMPLETE, {
    ...fields,
    visitId: "v",
  });
  const reply = {
    ...task,
    eligibleVisits: [],
    state: S.COMPLETED,
    visitId: "v",
    version: 2,
  };
  expect(() => applyChange(open, done, { ...reply, version: 1 })).toThrow();
  expect(() =>
    applyChange(open, done, { ...reply, visitId: "other" }),
  ).toThrow();
  expect(() =>
    applyChange(
      { ...open, tasks: [{ ...task, eligibleVisits: [] }] },
      done,
      reply,
    ),
  ).toThrow();
  expect(totals(applyChange(open, done, reply)).late).toBe(0);
  expect(() =>
    makeChange(origin, reply, A.CANCEL, { ...fields, reason: "test" }),
  ).toThrow();
});
test("stale and duplicate selections do not authorize a new edit", () => {
  const p = create(BodyPanelSchema, {
    patientId: "p",
    panelId: "p1",
    version: 1,
  });
  expect(currentPanel(p, [{ ...p, version: 2 }])).toBeFalsy();
  expect(currentPanel(p, [{ ...p, voided: true }])).toBeFalsy();
  expect(() => unique([p, p], (r) => r.panelId)).toThrow();
  const r = create(ReportSchema, {
    patientId: "p",
    reportId: "r1",
    version: 3,
    status: 3,
  });
  expect(currentReport(r, [{ ...r, acknowledgedAt: "now" }])).toBeFalsy();
});
test("one trend index keeps time order and splits devices", () => {
  const panels = Array.from({ length: 500 }, (_, i) =>
    create(BodyPanelSchema, {
      panelId: String(i),
      input: {
        deviceId: i < 250 ? "a" : "b",
        measuredAt: new Date(1700000000000 + i * 60000).toISOString(),
        values: [{ metric: 1, decimalValue: "65", unit: "kg" }],
      },
    }),
  );
  const rows = trendIndex(panels.reverse()).series.get("1-0")!;
  expect(rows).toHaveLength(500);
  expect(rows[0].device).toBe("a");
  expect(rows.filter((r, i) => comparable(rows[i - 1], r))).toHaveLength(498);
});
test("both imaging reads start before either result is available", async () => {
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const starts: string[] = [];
  const c = clinicClients(
    "http://127.0.0.1",
    "test",
    new AbortController().signal,
  );
  const mock = {
    ...c,
    imaging: {
      openStudy: async () => {
        starts.push("s");
        await gate;
        return { study: { patientId: "p", studyUid: "ct" }, annotations: [] };
      },
    },
    reports: {
      listWorklist: async () => {
        starts.push("r");
        await gate;
        return { patientId: "p", reports: [] };
      },
    },
  } as unknown as typeof c;
  const pending = readImaging(mock, "p", "ct");
  expect(starts).toEqual(["s", "r"]);
  finish();
  await expect(pending).resolves.toMatchObject({
    detail: { study: { studyUid: "ct" } },
    worklist: { reports: [] },
  });
});

test("clinic measurements keep distinct panels at KST midnight and equal instants", () => {
  const panel = (panelId: string, measuredAt: string) =>
    create(BodyPanelSchema, {
      panelId,
      input: {
        measuredAt,
        values: [{ metric: 1, decimalValue: "65", unit: "kg" }],
      },
    });
  const panels = [
    panel("b", "2026-12-28T15:00:00Z"),
    panel("a", "2026-12-29T00:00:00+09:00"),
    panel("c", "2026-12-28T23:59:00+09:00"),
  ];
  const rows = trendIndex(panels).series.get("1-0")!;
  expect(rows.map((r) => r.panelId)).toEqual(["c", "a", "b"]);
  expect(rows[1].date).toBe("2026-12-29T00:00:00+09:00");
  expect(comparable(rows[1], rows[2])).toBe(false);
  expect(trendIndex(panels.reverse()).series.get("1-0")).toEqual(rows);
});

import { ChartPageInfoSchema } from "../src/emr/clinic_pb";
import { pageLinks } from "../src/emr/paging";
test("clinic pages reject mismatched patient, snapshot, order, token and size", () => {
  const first = create(ChartPageInfoSchema, {
    number: 1,
    snapshotId: "a",
    nextToken: "c",
  });
  const target = pageLinks("p", 100, first)!.next!;
  const second = create(ChartPageInfoSchema, {
    number: 2,
    snapshotId: "a",
    previousToken: "b",
  });
  expect(pageLinks("p", 1, second, target)?.previous?.number).toBe(1);
  expect(() => pageLinks("other", 1, second, target)).toThrow();
  expect(() => pageLinks("p", 101, first)).toThrow();
  expect(() => pageLinks("p", 0, first)).toThrow();
  expect(() => pageLinks("p", 1, undefined, target)).toThrow();
  for (const patch of [
    { snapshotId: "b" },
    { number: 4 },
    { nextToken: "c" },
    { previousToken: "" },
  ])
    expect(() => pageLinks("p", 1, { ...second, ...patch }, target)).toThrow();
});

test("clinic study paging limits 10000 studies and checks worklist scope before display", async () => {
  const patientId = "p";
  const starts: string[] = [];
  const a = create(ReportSchema, {
    patientId,
    reportId: "a",
    version: 1,
    input: { studyUid: "ct" },
  });
  const b = create(ReportSchema, {
    patientId,
    reportId: "b",
    version: 1,
    input: { studyUid: "mr" },
  });
  let scoped = false;
  const c = clinicClients(
    "http://127.0.0.1",
    "test",
    new AbortController().signal,
  );
  const client = {
    ...c,
    imaging: {
      listStudies: async ({
        page,
      }: {
        page: { limit: number; token: string };
      }) => {
        starts.push(page.token);
        const offset = Number(page.token);
        expect(page.limit).toBe(100);
        const count = Math.min(10000 - offset, page.limit);
        return {
          patientId,
          studies: Array.from({ length: count }, (_, i) => ({
            patientId,
            studyUid: String(offset + i),
          })),
          page: {
            snapshotId: "s",
            number: 1 + offset / 100,
            previousToken: offset ? String(offset - 100) : "",
            nextToken: offset + count < 10000 ? String(offset + count) : "",
          },
        };
      },
    },
    reports: {
      listWorklist: async () => ({
        patientId,
        reports: [a, b],
        studyUid: scoped ? "ct" : "",
      }),
    },
  } as unknown as typeof c;
  const first = await readStudyPage(client, patientId);
  expect(starts).toEqual([""]);
  const second = await readStudyPage(client, patientId, first.links?.next);
  expect(second.studies).toHaveLength(100);
  expect(second.studies[0].studyUid).toBe("100");
  expect(starts).toEqual(["", "100"]);
  expect((await readReportPage(client, patientId, "ct")).reports).toEqual([a]);
  scoped = true;
  await expect(readReportPage(client, patientId, "ct")).rejects.toThrow();
});

import { canPublish, acceptedPublication } from "../src/emr/reportPublication";
import { Report_Status as Status } from "../src/emr/clinic_pb";
test("clinic publication blocks stale, unsigned, empty, changed and unauthorized revisions", () => {
  const saved = create(ReportSchema, {
    patientId: "p",
    reportId: "r",
    version: 1,
    status: Status.DRAFT,
    canPublishPreliminary: true,
    canIssue: true,
    input: {
      studyUid: "ct",
      impression: "saved",
      findings: [{ text: "finding" }],
    },
  });
  expect(canPublish("issue", saved, [saved], false)).toBe(true);
  expect(canPublish("issue", saved, [saved], true)).toBe(false);
  expect(
    canPublish("issue", saved, [{ ...saved, canIssue: false }], false),
  ).toBe(false);
  expect(canPublish("issue", saved, [{ ...saved, version: 2 }], false)).toBe(
    false,
  );
  const blank = { ...saved, input: { ...saved.input!, impression: " " } };
  expect(canPublish("issue", blank, [blank], false)).toBe(false);
  const preliminary = { ...saved, version: 2, status: Status.PRELIMINARY };
  expect(acceptedPublication("publishPreliminary", saved, preliminary)).toBe(
    true,
  );
  expect(
    canPublish("publishPreliminary", preliminary, [preliminary], false),
  ).toBe(false);
  const final = {
    ...saved,
    version: 3,
    status: Status.FINAL,
    signedBy: "reader",
    signedAt: "2026-12-28T00:00:00Z",
  };
  expect(acceptedPublication("issue", preliminary, final)).toBe(true);
  for (const patch of [
    { version: 2 },
    { signedBy: "" },
    { signedAt: "" },
    { acknowledgedAt: "old" },
    { input: blank.input },
    { patientId: "other" },
  ])
    expect(
      acceptedPublication("issue", preliminary, { ...final, ...patch }),
    ).toBe(false);
});

import { acceptsChange, currentReceipt } from "../src/emr/reportAddenda";
test("corrections and successive addenda reopen receipt for the exact published content", () => {
  const signed = { signedBy: "reader", signedAt: "time" };
  const report = (version: number, entries: number[] = []) =>
    create(ReportSchema, {
      patientId: "p",
      reportId: "r",
      input: { studyUid: "s", impression: "original" },
      status: version === 1 ? Status.FINAL : Status.AMENDED,
      version,
      contentVersion: version,
      ...signed,
      addenda: entries.map((v) => ({
        version: v,
        text: "note" + v,
        ...signed,
      })),
    });
  const first = report(1),
    corrected = report(2),
    one = report(3, [3]),
    two = report(4, [3, 4]);
  expect(acceptsChange(first, corrected, "amend")).toBe(true);
  const receipt = {
    acknowledgedBy: "doctor",
    acknowledgedAt: "now",
    acknowledgedVersion: 1,
  };
  expect(acceptsChange({ ...first, ...receipt }, corrected, "amend")).toBe(
    true,
  );
  expect(acceptsChange(corrected, one, "appendAddendum", "note3")).toBe(true);
  expect(acceptsChange(one, two, "appendAddendum", "note4")).toBe(true);
  expect(
    acceptsChange(one, { ...two, ...receipt }, "appendAddendum", "note4"),
  ).toBe(false);
  const late = { ...two, ...receipt, version: 5 };
  expect(currentReceipt(late)).toBe(false);
  expect(acceptsChange(two, late, "acknowledge")).toBe(false);
  expect(
    acceptsChange(two, { ...late, acknowledgedVersion: 4 }, "acknowledge"),
  ).toBe(true);
  two.addenda[0].text = "rewritten";
  expect(acceptsChange(one, two, "appendAddendum", "note4")).toBe(false);
});

import { NotificationSchema } from "../src/emr/clinic_pb";
import { hasCurrentNotification } from "../src/emr/reportNotifications";
test("contact is append-only, scoped to published content, independent of receipt", () => {
  const old = create(NotificationSchema, {
    contentVersion: 1,
    requestId: "old",
    recipient: "reader",
    channel: "phone",
    sentAt: "2026-12-28T00:00:00Z",
  });
  const sent = { ...old, contentVersion: 3, requestId: "new" };
  const saved = create(ReportSchema, {
    patientId: "p",
    reportId: "r",
    version: 4,
    contentVersion: 3,
    status: Status.AMENDED,
    input: { studyUid: "s" },
    notifications: [old],
    acknowledgedBy: "reader",
    acknowledgedVersion: 3,
    acknowledgedAt: "now",
  });
  const reply = { ...saved, version: 5, notifications: [old, sent] };
  const accept = (r: typeof saved) =>
    acceptsChange(saved, r, "recordNotification", "", sent);
  expect(hasCurrentNotification(saved)).toBe(false);
  expect(hasCurrentNotification(reply)).toBe(true);
  expect(accept(reply)).toBe(true);
  expect(accept({ ...reply, acknowledgedBy: "other" })).toBe(false);
  expect(accept({ ...reply, notifications: [sent] })).toBe(false);
  expect(
    accept({ ...reply, notifications: [old, { ...sent, recipient: "other" }] }),
  ).toBe(false);
  expect(
    accept({ ...reply, notifications: [old, { ...sent, contentVersion: 1 }] }),
  ).toBe(false);
  expect(accept({ ...reply, notifications: [old, sent, sent] })).toBe(false);
  expect(
    acceptsChange(
      saved,
      { ...reply, notifications: [old, old] },
      "recordNotification",
      "",
      old,
    ),
  ).toBe(false);
});

import { ScreeningResultSchema } from "../src/emr/clinic_pb";
import { screeningTasks, validateScreening } from "../src/emr/screeningResult";
test("screening links require patient, study, signed content and exact source versions", () => {
  const identity = { patientId: "p", screeningId: "s", version: 2 };
  const row = create(ScreeningResultSchema, {
    identity,
    screeningDate: "2026-12-27",
    summary: "summary",
    reports: [
      {
        study: { patientId: "p", studyUid: "uid" },
        report: {
          patientId: "p",
          reportId: "a",
          version: 5,
          contentVersion: 3,
          status: Status.FINAL,
          signedBy: "reader",
          signedAt: "now",
          input: { studyUid: "uid", impression: "CT" },
        },
      },
    ],
  });
  expect(validateScreening(row, identity)).toBe(row);
  const list = create(FollowUpListSchema, {
    patientId: "p",
    tasks: [
      source,
      { ...source, version: 5 },
      { ...source, kind: 1, recordId: "s", version: 2 },
      { ...source, kind: 1, recordId: "s", version: 1 },
    ].map((s, i) => ({ taskId: String(i), patientId: "p", source: s })),
  });
  expect(screeningTasks(row, list).map((t) => t.taskId)).toEqual(["0", "2"]);
  expect(() => validateScreening(row, { ...identity, version: 3 })).toThrow();
  expect(() =>
    validateScreening(
      { ...row, reports: [...row.reports, ...row.reports] },
      identity,
    ),
  ).toThrow();
  const r = row.reports[0].report!;
  for (const patch of [
    { patientId: "other" },
    { status: Status.DRAFT },
    { signedBy: "" },
    { contentVersion: 6 },
    { input: { ...r.input!, studyUid: "other" } },
  ]) {
    expect(() =>
      validateScreening(
        {
          ...row,
          reports: [{ ...row.reports[0], report: { ...r, ...patch } }],
        },
        identity,
      ),
    ).toThrow();
  }
});

import {
  FramePreviewSchema,
  FramePreviewQuerySchema,
} from "../src/emr/clinic_pb";
import { validatePreview } from "../src/emr/framePreviewModel";
test("frame previews bind each marker to the selected patient, study, SOP, frame and pixel grid", () => {
  const frame = { seriesUid: "1.2.3.4", sopUid: "1.2.3.4.2", frameNumber: 2 };
  const q = create(FramePreviewQuerySchema, {
    patientId: "p",
    studyUid: "1.2.3",
    frame,
  });
  const make = () =>
    create(FramePreviewSchema, {
      identity: q,
      frameCount: 2,
      width: 2,
      height: 1,
      gray8: new Uint8Array([1, 2]),
      gridFingerprint: "grid",
      points: [
        {
          x: 0,
          y: 0,
          annotation: {
            annotationId: "a",
            patientId: "p",
            version: 1,
            input: {
              studyUid: q.studyUid,
              frame,
              gridFingerprint: "grid",
              label: "label",
            },
          },
        },
      ],
    });
  expect(validatePreview(q, make()).points[0].x).toBe(0);
  for (const edit of [
    (r: ReturnType<typeof make>) => (r.frameCount = 1),
    (r: ReturnType<typeof make>) => (r.width = 1025),
    (r: ReturnType<typeof make>) => (r.gray8 = new Uint8Array(1)),
    (r: ReturnType<typeof make>) => (r.points[0].x = 2),
    (r: ReturnType<typeof make>) => (r.points[0].y = undefined),
    (r: ReturnType<typeof make>) =>
      (r.points[0].annotation!.patientId = "other"),
    (r: ReturnType<typeof make>) =>
      (r.points[0].annotation!.input!.frame!.frameNumber = 1),
    (r: ReturnType<typeof make>) =>
      (r.points[0].annotation!.input!.frame!.sopUid = "1.9"),
    (r: ReturnType<typeof make>) =>
      (r.points[0].annotation!.input!.gridFingerprint = "other"),
    (r: ReturnType<typeof make>) =>
      (r.points[0].annotation!.input!.studyUid = "1.9"),
  ]) {
    const r = make();
    edit(r);
    expect(() => validatePreview(q, r)).toThrow();
  }
  expect(() => validatePreview({ ...q, patientId: "other" }, make())).toThrow();
});

import {
  priorReports,
  compareReferences,
  validReferences,
} from "../src/emr/reportHistoryModel";
test("report comparisons require a matching current snapshot and distinct attachment references", () => {
  const row = (version: number) =>
    create(ReportSchema, {
      patientId: "p",
      reportId: "r",
      version,
      input: { studyUid: "1.2", attachmentRefs: ["ref" + version] },
    });
  const current = row(4),
    first = row(1),
    third = row(3);
  const list = create(ReportListSchema, {
    patientId: "p",
    studyUid: "1.2",
    reports: [first, current, third],
  });
  expect(priorReports(list, current).map((r) => r.version)).toEqual([3, 1]);
  expect(compareReferences(["a", "b"], ["b", "c"])).toEqual({
    kept: 1,
    added: 1,
    removed: 1,
  });
  expect(validReferences([" "])).toBe(false);
  for (const bad of [
    row(0),
    row(5),
    { ...third, patientId: "other" },
    { ...third, reportId: "other" },
    { ...third, input: { ...third.input!, studyUid: "1.3" } },
    { ...third, input: { ...third.input!, attachmentRefs: ["a", "a"] } },
    current,
  ]) {
    expect(() =>
      priorReports({ ...list, reports: [current, bad] }, current),
    ).toThrow();
  }
  expect(() => priorReports({ ...list, reports: [first] }, current)).toThrow();
  expect(() =>
    priorReports(list, {
      ...current,
      input: { ...current.input!, impression: "different" },
    }),
  ).toThrow();
});

test("review metadata cannot establish receipt for draft, unsigned or stale content", () => {
  const r = create(ReportSchema, {
    status: Status.FINAL,
    version: 5,
    contentVersion: 4,
    signedBy: "reader",
    signedAt: "time",
    acknowledgedVersion: 4,
    acknowledgedBy: "recipient",
    acknowledgedAt: "time",
  });
  expect(currentReceipt(r)).toBe(true);
  for (const status of [
    Status.DRAFT,
    Status.PRELIMINARY,
    Status.ENTERED_IN_ERROR,
  ])
    expect(currentReceipt({ ...r, status })).toBe(false);
  expect(currentReceipt({ ...r, signedBy: "" })).toBe(false);
  expect(currentReceipt({ ...r, acknowledgedVersion: 3 })).toBe(false);
});

import { BodyRecordResultSchema, BodyInputSchema } from "../src/emr/clinic_pb";
import { resolveRecord } from "../src/emr/bodyIdentity";
test("keyed body records reject a mismatched key, stale request and changed create reply", () => {
  const sent = create(BodyInputSchema, {
    source: "lab",
    deviceId: "device",
    testId: "test",
    measuredAt: "2026-12-28T00:00:00Z",
    values: [{ metric: 1, unit: "kg", decimalValue: "61" }],
  });
  const reply = create(BodyRecordResultSchema, {
    outcome: 1,
    requestId: "req",
    panel: { patientId: "p", panelId: "m", version: 1, input: sent },
  });
  const check = (r: typeof reply) => resolveRecord(r, "p", "req", sent);
  expect(check(reply).existing).toBe(false);
  expect(() => check({ ...reply, requestId: "old" })).toThrow();
  expect(() => check({ ...reply, outcome: 0 })).toThrow();
  const panel = reply.panel!;
  expect(() =>
    check({ ...reply, panel: { ...panel, patientId: "other" } }),
  ).toThrow();
  for (const change of [
    { source: "other" },
    { deviceId: "other" },
    { testId: "other" },
  ])
    expect(() =>
      check({
        ...reply,
        outcome: 2,
        panel: { ...panel, input: { ...sent, ...change } },
      }),
    ).toThrow();
  const different = {
    ...panel,
    input: { ...sent, values: [{ ...sent.values[0], decimalValue: "66" }] },
  };
  expect(() => check({ ...reply, panel: different })).toThrow();
  expect(check({ ...reply, outcome: 2, panel: different }).existing).toBe(true);
  expect(
    check({ ...reply, outcome: 2, panel: { ...panel, voided: true } }).panel
      .voided,
  ).toBe(true);
});

test("a cited measurement stays distinct from corrections and voids in the same screening", () => {
  const identity = { patientId: "p", screeningId: "screen", version: 4 };
  const panel = (version: number) => ({
    patientId: "p",
    panelId: "body",
    version,
    input: {
      measuredAt: "2026-12-27T07:00:00Z",
      screeningId: "screen",
      deviceId: "scale",
      values: [{ metric: 1, unit: "kg", decimalValue: String(60 + version) }],
    },
  });
  const make = () =>
    create(ScreeningResultSchema, {
      identity,
      screeningDate: "2026-12-27",
      summary: "summary",
      bodyCitations: [{ cited: panel(2), latest: panel(3) }],
    });
  const row = make();
  row.bodyCitations[0].latest!.voided = true;
  expect(
    validateScreening(row, identity).bodyCitations[0].cited!.input!.values[0]
      .decimalValue,
  ).toBe("62");
  for (const patch of [
    { patientId: "other" },
    { panelId: "other" },
    { version: 1 },
    { version: 2 },
    { input: { ...panel(3).input, screeningId: "other" } },
    { input: { ...panel(3).input, deviceId: "other" } },
  ]) {
    const invalid = make();
    Object.assign(invalid.bodyCitations[0].latest!, patch);
    expect(() => validateScreening(invalid, identity)).toThrow();
  }
  const duplicate = make();
  duplicate.bodyCitations.push(...duplicate.bodyCitations);
  expect(() => validateScreening(duplicate, identity)).toThrow();
});

import { BodyRevisionsSchema } from "../src/emr/clinic_pb";
import { revisionPage } from "../src/emr/bodyRevisionModel";
test("revision pages reject stale or cross-panel history and repeated boundary rows", () => {
  const current = create(BodyPanelSchema, {
    patientId: "p",
    panelId: "m",
    version: 3,
    voided: true,
    input: {
      source: "manual",
      measuredAt: "2026-12-28T00:00:00Z",
      values: [{ metric: 1, decimalValue: "0", unit: "kg" }],
    },
  });
  const row = { ...current, version: 2, voided: false };
  const response = create(BodyRevisionsSchema, {
    patientId: "p",
    panelId: "m",
    currentVersion: 3,
    prior: [row],
    page: { number: 1, snapshotId: "snap", nextToken: "older" },
  });
  const page = revisionPage(response, current);
  expect(page.prior[0].input!.values[0].decimalValue).toBe("0");
  for (const bad of [
    { ...row, patientId: "other" },
    { ...row, panelId: "other" },
    { ...row, version: 3 },
    { ...row, input: { ...row.input!, deviceId: "other" } },
  ])
    expect(() =>
      revisionPage({ ...response, prior: [bad] }, current),
    ).toThrow();
  expect(() =>
    revisionPage({ ...response, currentVersion: 4 }, current),
  ).toThrow();
  expect(() =>
    revisionPage({ ...response, prior: [row, row] }, current),
  ).toThrow();
  expect(() =>
    revisionPage(
      {
        ...response,
        page: {
          ...response.page!,
          number: 2,
          nextToken: "",
          previousToken: "back",
        },
      },
      current,
      page.links!.next,
      page,
    ),
  ).toThrow();
});

import { MyAppointmentsSchema } from "../src/emr/clinic_pb";
import { appointmentPage } from "../src/emr/patient/appointments";
test("self appointments reject mixed identities, duplicate IDs, invalid times, and unknown status", () => {
  const reply = create(MyAppointmentsSchema, {
    patientId: "self",
    page: { number: 1, snapshotId: "s" },
    appointments: [
      {
        patientId: "self",
        appointmentId: "a",
        version: 1,
        state: 2,
        clinic: "Test",
        service: "Follow-up",
        startsAt: "2026-12-29T09:00:00+09:00",
        endsAt: "2026-12-29T09:30:00+09:00",
      },
    ],
  });
  const row = reply.appointments[0];
  expect(appointmentPage(reply).appointments).toHaveLength(1);
  for (const patch of [
    { patientId: "staff" },
    { state: 0 },
    { canRequestConfirmation: true },
    { confirmationReference: "VC" },
    { state: 4, confirmationReference: " " },
    { endsAt: row.startsAt },
    { startsAt: "2026-02-30T09:00:00Z" },
    { startsAt: "2026-12-28T09:00:00" },
  ])
    expect(() =>
      appointmentPage({ ...reply, appointments: [{ ...row, ...patch }] }),
    ).toThrow();
  expect(() =>
    appointmentPage({ ...reply, appointments: [row, row] }),
  ).toThrow();
});

import { MyMessagesSchema, MyReleasesSchema } from "../src/emr/clinic_pb";
import { inboxPage, releasePage } from "../src/emr/patient/patientServices";
test("personal inbox validates the entire page before displaying messages", () => {
  const reply = create(MyMessagesSchema, {
    patientId: "self",
    page: { number: 1, snapshotId: "inbox" },
    messages: [
      {
        patientId: "self",
        messageId: "m",
        sender: "Clinic",
        subject: "Visit",
        text: "<b>Desk</b>",
        releasedAt: "2026-12-29T00:00:00Z",
      },
    ],
  });
  const m = reply.messages[0];
  expect(inboxPage(reply).messages[0].text).toBe("<b>Desk</b>");
  for (const patch of [
    { patientId: "other" },
    { sender: " " },
    { text: " " },
    { releasedAt: "invalid" },
  ])
    expect(() =>
      inboxPage({ ...reply, messages: [{ ...m, ...patch }] }),
    ).toThrow();
  expect(() => inboxPage({ ...reply, messages: [m, m] })).toThrow();
  expect(() =>
    inboxPage(reply, {
      patientId: "other",
      number: 1,
      token: "x",
      snapshotId: "inbox",
    }),
  ).toThrow();
});

import {
  MyAppointmentSchema,
  VisitConfirmationReceiptSchema,
} from "../src/emr/clinic_pb";
import { visitReference, visitRequest } from "../src/emr/patient/appointments";
test("confirmation needs an eligible completed visit and an exact self receipt", () => {
  const row = create(MyAppointmentSchema, {
    patientId: "p",
    appointmentId: "a",
    version: 3,
    state: 4,
    canRequestConfirmation: true,
  });
  const q = visitRequest(row, "r");
  const receipt = create(VisitConfirmationReceiptSchema, {
    patientId: "p",
    request: q,
    reference: "vc",
    receivedAt: "2026-12-20T00:00:00Z",
  });
  expect(visitReference(row, q, receipt)).toBe("vc");
  for (const change of [
    { state: 2 },
    { canRequestConfirmation: false },
    { confirmationReference: "vc" },
  ])
    expect(() => visitRequest({ ...row, ...change }, "r")).toThrow();
  for (const change of [
    { patientId: "other" },
    { request: { ...q, expectedVersion: 2 } },
    { request: { ...q, requestId: "other" } },
    { reference: "" },
  ])
    expect(() => visitReference(row, q, { ...receipt, ...change })).toThrow();
});

test("release history rejects ambiguous events and foreign snapshots", () => {
  const patientId = "self";
  const reply = create(MyReleasesSchema, {
    patientId,
    page: { number: 1, snapshotId: "releases" },
    events: [
      {
        patientId,
        eventId: "r2",
        action: 2,
        kind: 2,
        version: 3,
        occurredAt: "2026-12-29T09:00:00Z",
      },
      {
        patientId,
        eventId: "r1",
        action: 1,
        kind: 1,
        version: 1,
        occurredAt: "2026-12-28T09:00:00Z",
      },
    ],
  });
  expect(releasePage(reply).events[0].withdrawn).toBe(true);
  for (const patch of [
    { patientId: "other" },
    { eventId: "r1" },
    { kind: 0 },
    { action: 0 },
    { version: 0 },
    { occurredAt: "bad" },
  ])
    expect(() =>
      releasePage({
        ...reply,
        events: [{ ...reply.events[0], ...patch }, reply.events[1]],
      }),
    ).toThrow();
  expect(() =>
    releasePage(reply, {
      patientId: "other",
      token: "x",
      snapshotId: "releases",
      number: 1,
    }),
  ).toThrow();
});

import { bookingRequest, bookingResult } from "../src/emr/patient/appointments";
import { MyBookingReceiptSchema } from "../src/emr/clinic_pb";
test("booking offers and receipts bind subject, prior visit and slot", () => {
  const patientId = "self";
  const a = {
    patientId,
    appointmentId: "a",
    version: 3,
    clinic: "A",
    service: "B",
    startsAt: "2026-12-29T00:00:00Z",
    endsAt: "2026-12-29T00:30:00Z",
    state: 2 as const,
  };
  const reply = create(MyAppointmentsSchema, {
    patientId,
    appointments: [a],
    page: { number: 1, snapshotId: "s" },
    offers: [{ ...a, action: 3, offerId: "o", appointmentVersion: 3 }],
  });
  const o = appointmentPage(reply).offers[0].offer;
  for (const patch of [
    { patientId: "other" },
    { appointmentVersion: 2 },
    { appointmentId: "b" },
    { slotId: "x" },
    { action: 0 },
  ])
    expect(() =>
      appointmentPage({ ...reply, offers: [{ ...o, ...patch }] }),
    ).toThrow();
  const q = bookingRequest(o, "id");
  const r = create(MyBookingReceiptSchema, {
    patientId,
    request: q,
    appointment: { ...a, version: 4, state: 3 },
  });
  expect(bookingResult(o, q, r).version).toBe(4);
  expect(() => bookingResult(o, q, { ...r, patientId: "other" })).toThrow();
  expect(() =>
    bookingResult(o, q, { ...r, request: { ...q, slotId: "other" } }),
  ).toThrow();
  expect(() =>
    bookingResult(o, q, { ...r, appointment: reply.appointments[0] }),
  ).toThrow();
});

import { ReceptionPageSchema } from "../src/emr/clinic_pb";
import { queuePage } from "../src/emr/receptionModel";
test("36 queue rejects foreign scope, stale filters, duplicate tickets and unknown state", () => {
  const s = {
    facilityId: "clinic",
    serviceDate: "2026-12-28",
    department: "General",
  };
  const r = create(ReceptionPageSchema, {
    ...s,
    page: { number: 1, nextToken: "n", snapshotId: "s" },
    tickets: [
      { ...s, ticketNumber: 7, stage: 1, checkedInAt: "2026-12-28T09:00:00Z" },
    ],
  });
  const next = queuePage(s, r).links?.next;
  for (const patch of [
    { department: "Other" },
    { facilityId: "other" },
    { serviceDate: "2026-12-27" },
    { stage: 0 },
    { ticketNumber: 0 },
    { checkedInAt: "bad" },
  ])
    expect(() =>
      queuePage(s, { ...r, tickets: [{ ...r.tickets[0], ...patch }] }),
    ).toThrow();
  expect(() =>
    queuePage(s, { ...r, tickets: [...r.tickets, ...r.tickets] }),
  ).toThrow();
  expect(() =>
    queuePage(
      { ...s, department: "" },
      {
        ...r,
        department: "",
        page: { ...r.page!, number: 2, nextToken: "", previousToken: "prev" },
      },
      next,
    ),
  ).toThrow();
});

import { AssignedFollowUpPageSchema } from "../src/emr/clinic_pb";
import { assignedPage } from "../src/emr/followUpBoardModel";
test("39 facility follow-ups reject scope, state, count and snapshot drift", () => {
  const f = { facilityId: "clinic", assignee: "Team A" };
  const r = create(AssignedFollowUpPageSchema, {
    ...f,
    clinicDate: "2026-12-28",
    page: { number: 1, snapshotId: "s" },
    openCount: 1,
    todayCount: 1,
    rows: [
      {
        facilityId: "clinic",
        task: {
          patientId: "p",
          taskId: "t",
          version: 1,
          state: 1,
          assignee: f.assignee,
          dueDate: "2026-12-28",
          source: { patientId: "p", recordId: "s", version: 1, kind: 1 },
        },
      },
    ],
  });
  expect(assignedPage(f, r).todayCount).toBe(1);
  const row = r.rows[0],
    task = row.task!;
  for (const patch of [
    { state: 2 },
    { assignee: "B" },
    { patientId: "other" },
    { dueDate: "2026-12-27" },
    { version: 0 },
  ])
    expect(() =>
      assignedPage(f, {
        ...r,
        rows: [{ ...row, task: { ...task, ...patch } }],
      }),
    ).toThrow();
  expect(() =>
    assignedPage(f, { ...r, rows: [{ ...row, facilityId: "other" }] }),
  ).toThrow();
  expect(() => assignedPage(f, { ...r, todayCount: 0 })).toThrow();
  const full = {
    ...r,
    openCount: 101,
    todayCount: 101,
    page: { ...r.page!, nextToken: "n" },
    rows: Array.from({ length: 100 }, (_, i) => ({
      ...row,
      task: { ...task, taskId: String(i) },
    })),
  };
  const next = assignedPage(f, full).links!.next;
  const last = {
    ...r,
    openCount: 101,
    todayCount: 101,
    page: { ...r.page!, number: 2, previousToken: "prev" },
  };
  expect(assignedPage(f, last, next).tasks.length).toBe(1);
  expect(() =>
    assignedPage(f, { ...last, todayCount: 100, overdueCount: 1 }, next),
  ).toThrow();
});

test("appointment choices can continue without a previous appointment", () => {
  const patientId = "self";
  const reply = create(MyAppointmentsSchema, {
    patientId,
    page: { number: 1, snapshotId: "choices", nextToken: "more" },
    offers: [
      {
        patientId,
        action: 1,
        offerId: "offer",
        slotId: "slot",
        slotVersion: 1,
        clinic: "clinic",
        service: "visit",
        startsAt: "2026-01-01T00:00:00Z",
        endsAt: "2026-01-01T00:10:00Z",
      },
    ],
  });
  const next = appointmentPage(reply).links?.next;
  expect(next?.number).toBe(2);
  expect(() => appointmentPage({ ...reply, offers: [] })).toThrow();
  const last = create(MyAppointmentsSchema, {
    patientId,
    offers: reply.offers,
    page: { number: 2, snapshotId: "choices", previousToken: "back" },
  });
  expect(appointmentPage(last, next).links?.previous?.number).toBe(1);
});
