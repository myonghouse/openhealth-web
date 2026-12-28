import { equals } from "@bufbuild/protobuf";
import {
  BodyInputSchema,
  BodyRecordResult_Outcome as Outcome,
  type BodyInput,
  type BodyRecordResult,
} from "./clinic_pb";
import { check, validValues } from "./clinicRpc";

export function sameMeasurement(a: BodyInput, b: BodyInput) {
  const ordered = (row: BodyInput) => ({
    ...row,
    values: [...row.values].sort(
      (x, y) => x.metric - y.metric || x.region - y.region,
    ),
  });
  return equals(BodyInputSchema, ordered(a), ordered(b));
}

export function resolveRecord(
  reply: BodyRecordResult,
  patientId: string,
  requestId: string,
  sent: BodyInput,
) {
  const p = reply.panel,
    input = p?.input;
  check(
    patientId &&
      requestId &&
      reply.requestId === requestId &&
      p &&
      p.patientId === patientId &&
      p.panelId.trim() &&
      p.version > 0 &&
      input &&
      input.measuredAt.trim() &&
      validValues(input.values) &&
      sent.source.trim() &&
      sent.deviceId.trim() &&
      sent.testId.trim() &&
      input.source === sent.source &&
      input.deviceId === sent.deviceId &&
      input.testId === sent.testId,
  );
  if (reply.outcome === Outcome.CREATED)
    check(!p.voided && sameMeasurement(input, sent));
  else check(reply.outcome === Outcome.EXISTING);
  return { panel: p, existing: reply.outcome === Outcome.EXISTING };
}
