import { sameMeasurement } from "./bodyIdentity";
import {
  FollowUpSource_Kind as Kind,
  Report_Status as Status,
  type ScreeningResult,
  type FollowUpSource,
  type FollowUpList,
} from "./clinic_pb";
import { check, validValues } from "./clinicRpc";
import { clinicDate } from "./followUpModel";
import { validAddenda } from "./reportAddenda";

export function screeningQuery(patientId: string, source: FollowUpSource) {
  check(
    patientId &&
      source.patientId === patientId &&
      source.kind === Kind.SCREENING &&
      source.recordId.trim() &&
      source.version,
  );
  return { patientId, screeningId: source.recordId, version: source.version };
}

export function validateScreening(
  row: ScreeningResult,
  query: ReturnType<typeof screeningQuery>,
) {
  const id = row.identity;
  check(
    id &&
      id.patientId === query.patientId &&
      id.screeningId === query.screeningId &&
      id.version === query.version &&
      clinicDate(row.screeningDate) &&
      row.summary.trim(),
  );
  const panels = new Set<string>();
  for (const { cited, latest } of row.bodyCitations) {
    check(
      cited &&
        latest &&
        cited.patientId === id.patientId &&
        latest.patientId === id.patientId &&
        cited.panelId.trim() &&
        cited.panelId === latest.panelId &&
        !panels.has(cited.panelId) &&
        !cited.voided &&
        cited.version > 0 &&
        latest.version >= cited.version,
    );
    const before = cited.input,
      now = latest.input;
    check(
      before &&
        now &&
        before.screeningId === id.screeningId &&
        now.screeningId === id.screeningId &&
        before.measuredAt.trim() &&
        before.measuredAt === now.measuredAt &&
        before.source === now.source &&
        before.deviceId === now.deviceId &&
        before.testId === now.testId &&
        validValues(before.values) &&
        validValues(now.values) &&
        (latest.version > cited.version ||
          (!latest.voided && sameMeasurement(before, now))),
    );
    panels.add(cited.panelId);
  }
  const ids = new Set<string>();
  for (const { study, report: r } of row.reports) {
    check(
      study &&
        study.patientId === id.patientId &&
        study.studyUid.trim() &&
        r &&
        r.patientId === id.patientId &&
        r.input?.studyUid === study.studyUid &&
        r.input.impression.trim() &&
        r.reportId.trim() &&
        !ids.has(r.reportId) &&
        (r.status === Status.FINAL || r.status === Status.AMENDED) &&
        r.contentVersion &&
        validAddenda(r) &&
        r.signedBy.trim() &&
        r.signedAt.trim(),
    );
    ids.add(r.reportId);
  }
  return row;
}

export function screeningTasks(row: ScreeningResult, list: FollowUpList) {
  const id = row.identity!;
  const versions = new Map(
    row.reports.map(({ report: r }) => [r!.reportId, r!.contentVersion]),
  );
  return list.tasks.filter(
    ({ source: s, patientId }) =>
      patientId === id.patientId &&
      s?.patientId === id.patientId &&
      (s.kind === Kind.SCREENING
        ? s.recordId === id.screeningId && s.version === id.version
        : s.kind === Kind.IMAGING_REPORT &&
          versions.get(s.recordId) === s.version),
  );
}
