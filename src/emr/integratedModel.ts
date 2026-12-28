export const emrKinds = [
  "PATIENT",
  "APPOINTMENT",
  "VITAL",
  "PROBLEM",
  "ALLERGY",
  "MEDICATION",
  "SOAP",
  "IMMUNIZATION",
  "PROCEDURE",
  "GOAL",
  "DEVICE",
  "FAMILY_HISTORY",
  "SOCIAL_HISTORY",
  "CARE_TEAM",
  "DIRECTIVE",
  "PRESCRIPTION",
  "LAB",
  "IMAGING",
  "REFERRAL",
  "FOLLOW_UP",
  "CONSENT",
  "MESSAGE",
  "ADMISSION",
  "NURSING",
  "MEDICATION_ADMINISTRATION",
  "RECONCILIATION",
  "CUSTOM",
] as const;
export type EmrKind = (typeof emrKinds)[number];
export type EmrEvent = {
  version: number;
  requestId: string;
  recordId: string;
  kind: EmrKind;
  action: string;
  fields: Record<string, string>;
  actor: string;
  recordedAt: string;
};
export type EmrChart = {
  patientId: string;
  version: number;
  events: EmrEvent[];
};
export const createFields = (kind: EmrKind) => [
  "title",
  ...(kind === "SOAP"
    ? ["subjective", "objective", "assessment", "plan"]
    : kind === "VITAL"
      ? ["value", "unit"]
      : kind === "APPOINTMENT"
        ? ["start", "clinician"]
        : kind === "PRESCRIPTION"
          ? ["reviewed", "dose", "route"]
          : kind === "CUSTOM"
            ? ["type"]
            : []),
  "note",
];
export function transitions(events: EmrEvent[]): string[] {
  const first = events[0],
    last = events.at(-1);
  if (!first || !last || last.action === "CANCEL") return [];
  if (first.kind === "APPOINTMENT")
    return (
      (
        {
          CREATE: ["CHECK_IN", "RESCHEDULE", "CANCEL", "NO_SHOW"],
          CHECK_IN: ["START", "CANCEL"],
          START: ["COMPLETE"],
          RESCHEDULE: ["CHECK_IN", "RESCHEDULE", "CANCEL", "NO_SHOW"],
        } as Record<string, string[]>
      )[last.action] ?? []
    );
  if (first.kind === "SOAP")
    return ["CREATE", "UPDATE"].includes(last.action)
      ? ["FINALIZE"]
      : ["FINALIZE", "ADDENDUM"].includes(last.action)
        ? ["ADDENDUM"]
        : [];
  if (["LAB", "IMAGING"].includes(first.kind))
    return last.action === "CREATE"
      ? ["REPORT", "CANCEL"]
      : ["REPORT", "AMEND"].includes(last.action)
        ? ["ACKNOWLEDGE"]
        : last.action === "ACKNOWLEDGE"
          ? ["AMEND"]
          : [];
  if (
    ["REFERRAL", "FOLLOW_UP", "GOAL"].includes(first.kind) &&
    last.action === "CREATE"
  )
    return first.kind === "GOAL" ? ["COMPLETE"] : ["COMPLETE", "CANCEL"];
  if (first.kind === "CONSENT" && last.action === "CREATE") return ["REVOKE"];
  if (first.kind === "GOAL" && last.action === "UPDATE") return ["COMPLETE"];
  if (first.kind === "ADMISSION" && last.action === "CREATE")
    return ["DISCHARGE"];
  return first.kind === "PRESCRIPTION" && last.action === "CREATE"
    ? ["CANCEL"]
    : [];
}
export const needsNote = (action: string) =>
  ["ADDENDUM", "AMEND", "REPORT", "CANCEL"].includes(action);
export function validFields(
  kind: EmrKind,
  action: string,
  fields: Record<string, string>,
): boolean {
  if (action === "RESCHEDULE")
    return (
      kind === "APPOINTMENT" &&
      validFields(kind, "CREATE", { ...fields, title: "Reschedule" })
    );
  if (action !== "CREATE") return !needsNote(action) || !!fields.note?.trim();
  if (createFields(kind).some((key) => key !== "note" && !fields[key]?.trim()))
    return false;
  if (kind === "VITAL" && !Number.isFinite(Number(fields.value))) return false;
  if (kind === "PRESCRIPTION" && fields.reviewed !== "true") return false;
  if (
    kind === "APPOINTMENT" &&
    (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:00(?:\.0+)?Z$/.test(fields.start) ||
      !Number.isFinite(Date.parse(fields.start)))
  )
    return false;
  return true;
}

export function customFields(raw = ""): Record<string, string> | null {
  if (!raw.trim()) return {};
  try {
    const fields = JSON.parse(raw);
    if (!fields || typeof fields !== "object" || Array.isArray(fields))
      return null;
    const entries = Object.entries(fields);
    if (
      entries.length > 37 ||
      entries.some(
        ([k, v]) =>
          !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(k) ||
          ["title", "type", "note"].includes(k) ||
          typeof v !== "string" ||
          v.length > 8192 ||
          v.includes("\0"),
      )
    )
      return null;
    return fields;
  } catch {
    return null;
  }
}

export function currentFields(events: EmrEvent[]) {
  return events.reduce<Record<string, string>>(
    (result, event) =>
      event.action === "UPDATE"
        ? { ...event.fields }
        : { ...result, ...event.fields },
    {},
  );
}
