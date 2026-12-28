import { accessToken, privileges, unauthorized } from "@/auth/session";
import {
  emrKinds,
  type EmrChart,
  type EmrEvent,
  type EmrKind,
} from "./integratedModel";

export class EmrConflict extends Error {}
export async function emrRequest(
  patientId: string,
  append?: {
    expectedVersion: number;
    requestId: string;
    recordId: string;
    kind: EmrKind;
    action: string;
    fields: Record<string, string>;
  },
): Promise<EmrChart> {
  const scopes = new Set(privileges().split(/\s+/));
  if (!scopes.has("emr.read") || (append && !scopes.has("emr.write")))
    throw Error("denied");
  const token = accessToken("emr");
  if (!token) throw Error("denied");
  const response = await fetch(
    append ? "/api/emr/v1/append" : "/api/emr/v1/read",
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
      body: JSON.stringify({ patientId, ...append }),
    },
  );
  if (response.status === 401) unauthorized(token);
  if (response.status === 409) throw new EmrConflict();
  if (!response.ok) throw Error("request failed");
  const body = await response.json();
  if (
    body.patientId !== patientId ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0 ||
    (body.events !== undefined && !Array.isArray(body.events))
  )
    throw Error("invalid response");
  const events: EmrEvent[] = body.events ?? [];
  if (
    events.length !== body.version ||
    events.some(
      (event, index) =>
        event?.version !== index + 1 ||
        !event ||
        !Number.isSafeInteger(event.version) ||
        event.version < 1 ||
        event.version > body.version ||
        typeof event.recordId !== "string" ||
        typeof event.requestId !== "string" ||
        !emrKinds.includes(event.kind) ||
        typeof event.action !== "string" ||
        typeof event.actor !== "string" ||
        !Number.isFinite(Date.parse(event.recordedAt)) ||
        !event.fields ||
        typeof event.fields !== "object" ||
        Array.isArray(event.fields) ||
        Object.values(event.fields).some((value) => typeof value !== "string"),
    )
  )
    throw Error("invalid response");
  return {
    patientId,
    version: body.version,
    events: [...events].sort((a, b) => a.version - b.version),
  };
}
