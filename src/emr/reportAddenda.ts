import { preservesNotifications } from "./reportNotifications";
import { equals } from "@bufbuild/protobuf";
import {
  Report_Status as Status,
  ReportInputSchema,
  ReportAddendumSchema,
  type Report,
  type Notification,
} from "./clinic_pb";

export function currentReceipt(r: Report) {
  return (
    (r.status === Status.FINAL || r.status === Status.AMENDED) &&
    !!r.signedBy.trim() &&
    !!r.signedAt.trim() &&
    r.contentVersion > 0 &&
    r.contentVersion <= r.version &&
    r.acknowledgedVersion === r.contentVersion &&
    !!r.acknowledgedBy.trim() &&
    !!r.acknowledgedAt.trim()
  );
}

export function validAddenda(r: Report) {
  let previous = 0;
  for (const a of r.addenda) {
    if (
      a.version <= previous ||
      a.version > r.contentVersion ||
      !a.text.trim() ||
      !a.signedBy.trim() ||
      !a.signedAt.trim()
    )
      return false;
    previous = a.version;
  }
  return r.contentVersion <= r.version;
}

export function acceptsChange(
  saved: Report,
  reply: Report,
  op: "amend" | "appendAddendum" | "acknowledge" | "recordNotification",
  text = "",
  sent?: Notification,
) {
  if (
    (saved.status !== Status.FINAL && saved.status !== Status.AMENDED) ||
    saved.patientId !== reply.patientId ||
    saved.reportId !== reply.reportId ||
    !saved.input ||
    !reply.input ||
    saved.input.studyUid !== reply.input.studyUid ||
    reply.version < saved.version ||
    (op === "recordNotification") !== !!sent ||
    !preservesNotifications(saved, reply, sent) ||
    !validAddenda(saved) ||
    !validAddenda(reply) ||
    reply.addenda.length !==
      saved.addenda.length + Number(op === "appendAddendum") ||
    !saved.addenda.every((a, i) =>
      equals(ReportAddendumSchema, a, reply.addenda[i]),
    )
  )
    return false;
  if (op !== "amend" && !equals(ReportInputSchema, saved.input, reply.input))
    return false;
  if (op === "acknowledge" || op === "recordNotification") {
    return (
      reply.status === saved.status &&
      reply.contentVersion === (saved.contentVersion || saved.version) &&
      reply.signedBy === saved.signedBy &&
      reply.signedAt === saved.signedAt &&
      (op === "acknowledge"
        ? currentReceipt(reply)
        : currentReceipt(reply) === currentReceipt(saved))
    );
  }
  if (
    reply.version <= saved.version ||
    reply.status !== Status.AMENDED ||
    reply.contentVersion !== reply.version ||
    !reply.signedBy.trim() ||
    !reply.signedAt.trim() ||
    reply.acknowledgedVersion ||
    reply.acknowledgedAt ||
    reply.acknowledgedBy
  )
    return false;
  if (op === "amend") return true;
  const last = reply.addenda.at(-1);
  return (
    !!last &&
    !!text.trim() &&
    last.text === text.trim() &&
    last.version === reply.version &&
    last.signedBy === reply.signedBy &&
    last.signedAt === reply.signedAt
  );
}
