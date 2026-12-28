import { createClient, Code, ConnectError } from "@connectrpc/connect";
import { createGrpcWebTransport } from "@connectrpc/connect-web";
import {
  PatientRecordsService,
  ReceptionService,
  BodyCompositionService,
  FollowUpService,
  ImagingService,
  ImagingReportService,
  type BodyValue,
} from "./clinic_pb";

export function clinicClients(
  baseUrl: string,
  token: string,
  signal: AbortSignal,
) {
  const transport = createGrpcWebTransport({
    baseUrl,
    defaultTimeoutMs: 30000,
    useBinaryFormat: true,
    fetch: (url, opts) =>
      fetch(url, {
        ...opts,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
      }),
  });
  return {
    reception: createClient(ReceptionService, transport),
    patient: createClient(PatientRecordsService, transport),
    follow: createClient(FollowUpService, transport),
    body: createClient(BodyCompositionService, transport),
    imaging: createClient(ImagingService, transport),
    reports: createClient(ImagingReportService, transport),
    options: { signal, headers: { Authorization: "Bearer " + token } },
  };
}
export function check(ok: unknown): asserts ok {
  if (!ok) throw new ConnectError("Invalid response", Code.DataLoss);
}
export function owned(patient: string, rows: readonly { patientId: string }[]) {
  check(patient && rows.every((row) => row.patientId === patient));
}
export const metrics = [
  "",
  "체중",
  "BMI",
  "체지방률",
  "체지방량",
  "골격근량",
  "제지방량",
  "총수분",
  "세포내수분",
  "세포외수분",
  "세포외수분비",
  "단백질",
  "무기질",
  "기초대사량",
  "내장지방 수준",
  "점수",
  "허리엉덩이비",
];
export const units = [
  "",
  "kg",
  "kg/m2",
  "%",
  "kg",
  "kg",
  "kg",
  "L",
  "L",
  "L",
  "1",
  "kg",
  "kg",
  "kcal/day",
  "level",
  "score",
  "1",
];
export function validValues(
  values: Pick<BodyValue, "metric" | "decimalValue" | "unit" | "region">[],
) {
  return (
    values.length > 0 &&
    new Set(values.map((v) => v.metric + "-" + v.region)).size ===
      values.length &&
    values.every(
      ({ metric, decimalValue: v, unit, region: r }) =>
        !!units[metric] &&
        unit === units[metric] &&
        (r === 0 || ([4, 5].includes(metric) && r >= 1 && r <= 5)) &&
        /^\d+(\.\d+)?$/.test(v) &&
        Number.isFinite(+v) &&
        (metric !== 3 || +v <= 100) &&
        (metric !== 10 || +v <= 1),
    )
  );
}
