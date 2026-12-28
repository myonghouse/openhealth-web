import { equals } from "@bufbuild/protobuf";
import {
  ReportInputSchema,
  ReportAddendumSchema,
  type Report,
  type ReportList,
} from "./clinic_pb";
import { check } from "./clinicRpc";

export function validReferences(refs: string[]) {
  return (
    refs.every((ref) => ref.trim().length > 0) &&
    new Set(refs).size === refs.length
  );
}
export function priorReports(list: ReportList, current: Report) {
  const ids = new Set<number>();
  check(
    !list.page &&
      current.input?.studyUid &&
      current.reportId.trim() &&
      list.patientId === current.patientId &&
      (!list.studyUid || list.studyUid === current.input.studyUid),
  );
  for (const row of list.reports) {
    check(
      row.patientId === current.patientId &&
        row.reportId === current.reportId &&
        row.input?.studyUid === current.input.studyUid &&
        row.version > 0 &&
        row.version <= current.version &&
        !ids.has(row.version) &&
        validReferences(row.input.attachmentRefs),
    );
    ids.add(row.version);
    if (row.version === current.version)
      check(
        row.status === current.status &&
          row.contentVersion === current.contentVersion &&
          equals(ReportInputSchema, row.input, current.input) &&
          row.addenda.length === current.addenda.length &&
          row.addenda.every((a, i) =>
            equals(ReportAddendumSchema, a, current.addenda[i]),
          ),
      );
  }
  check(ids.has(current.version));
  return list.reports
    .filter((r) => r.version < current.version)
    .sort((a, b) => b.version - a.version);
}

export function compareReferences(prior: string[], current: string[]) {
  const before = new Set(prior),
    now = new Set(current);
  const kept = current.filter((r) => before.has(r)).length;
  return { kept, added: now.size - kept, removed: before.size - kept };
}
