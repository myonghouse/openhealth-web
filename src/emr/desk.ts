import { accessToken, privileges, unauthorized } from "@/auth/session";
import {
  validDeskHistory,
  type DeskAppend,
  deskFields,
  type DeskChart,
} from "./deskModel";
export class DeskConflict extends Error {}
export async function deskRequest(
  patientId: string,
  payerId: string,
  append?: DeskAppend,
  receiptId?: string,
): Promise<DeskChart> {
  const scopes = new Set(privileges().split(/\s+/));
  if (
    !patientId.trim() ||
    !payerId.trim() ||
    !scopes.has("emr.desk.read") ||
    (append && !scopes.has("emr.desk.write"))
  )
    throw Error("denied");
  const token = accessToken("desk");
  if (!token) throw Error("denied");
  const response = await fetch(
    `/api/emr/v1/desk/${append ? "append" : "read"}`,
    {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ patientId, payerId, receiptId, ...append }),
    },
  );
  if (response.status === 401) unauthorized(token);
  if (response.status === 409) throw new DeskConflict();
  if (!response.ok) throw Error("request failed");
  const body: DeskChart = await response.json();
  if (
    !body ||
    body.patientId !== patientId ||
    body.payerId !== payerId ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0 ||
    !Array.isArray(body.visits) ||
    !Array.isArray(body.events)
  )
    throw Error("invalid response");
  if (
    body.visits.some(
      (v) =>
        !v ||
        ![v.visitId, v.serviceDate, v.stage, v.insurance, v.claim].every(
          (value) => typeof value === "string",
        ) ||
        ![
          v.gross,
          v.patientDue,
          v.benefit,
          v.nonCovered,
          v.paid,
          v.balance,
        ].every(
          (value) =>
            Number.isInteger(value) && value >= 0 && value <= 2147483647,
        ) ||
        (v.receiptId != null && typeof v.receiptId !== "string"),
    )
  )
    throw Error("invalid response");
  if (
    body.events.length !== body.version ||
    body.events.some(
      (e, i) =>
        e?.version !== i + 1 ||
        !e ||
        ![e.visitId, e.requestId, e.actor, e.recordedAt].every(
          (value) => typeof value === "string",
        ) ||
        !Number.isSafeInteger(e.version) ||
        e.version < 1 ||
        e.version > body.version ||
        !Object.hasOwn(deskFields, e.operation) ||
        !e.fields ||
        typeof e.fields !== "object" ||
        Array.isArray(e.fields) ||
        Object.values(e.fields).some((value) => typeof value !== "string"),
    )
  )
    throw Error("invalid response");
  if (accessToken("desk") !== token || !validDeskHistory(body, append))
    throw Error("invalid desk history");
  if (
    receiptId &&
    (body.events.at(-1)?.operation !== "RECEIPT" ||
      body.events.at(-1)?.requestId !== receiptId)
  )
    throw Error("invalid statement");
  return body;
}
