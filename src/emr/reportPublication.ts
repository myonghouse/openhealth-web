import { equals } from "@bufbuild/protobuf";
import {
  ReportInputSchema,
  Report_Status as Status,
  type Finding,
  type Report,
} from "./clinic_pb";
import { currentReport } from "./clinicCollections";
export const units = ["mm", "cm", "mm2", "cm2", "mm3", "cm3", "mL"];
export function validFindings(items: Finding[]) {
  return (
    items.length > 0 &&
    items.every(
      (f) =>
        f.text.trim() &&
        ((!f.size && !f.unit) ||
          (units.includes(f.unit) &&
            /^\d+(\.\d+)?$/.test(f.size) &&
            Number.isFinite(+f.size) &&
            +f.size > 0)),
    )
  );
}

export type Publication = "publishPreliminary" | "issue";
export function canPublish(
  op: Publication,
  saved: Report | undefined,
  rows: Report[],
  dirty: boolean,
) {
  if (
    !saved?.input ||
    dirty ||
    !saved.version ||
    !saved.reportId.trim() ||
    !saved.input.studyUid.trim() ||
    !saved.input.impression.trim() ||
    !validFindings(saved.input.findings) ||
    !currentReport(saved, rows)
  )
    return false;
  const current = rows.find((r) => r.reportId === saved.reportId);
  if (!current?.input || !equals(ReportInputSchema, saved.input, current.input))
    return false;
  return op === "publishPreliminary"
    ? saved.status === Status.DRAFT && current.canPublishPreliminary
    : (saved.status === Status.DRAFT || saved.status === Status.PRELIMINARY) &&
        current.canIssue;
}

export function acceptedPublication(
  op: Publication,
  saved: Report,
  reply: Report,
) {
  return (
    reply.reportId === saved.reportId &&
    reply.patientId === saved.patientId &&
    reply.version > saved.version &&
    !reply.acknowledgedVersion &&
    !reply.addenda.length &&
    (!reply.contentVersion || reply.contentVersion === reply.version) &&
    !reply.acknowledgedAt &&
    !reply.acknowledgedBy &&
    !!reply.input &&
    !!saved.input &&
    equals(ReportInputSchema, reply.input, saved.input) &&
    (op === "publishPreliminary"
      ? reply.status === Status.PRELIMINARY
      : reply.status === Status.FINAL &&
        !!reply.signedBy.trim() &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(
          reply.signedAt,
        ) &&
        Number.isFinite(Date.parse(reply.signedAt)))
  );
}
