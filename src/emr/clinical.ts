import { QueryClient, useQueries } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { accessToken, unauthorized } from "@/auth/session";
import { fhirBytes } from "@/lib/fhir";
import type { Source } from "../types";
import { synthetic } from "./synthetic";

export const resources = [
  "Encounter",
  "Observation",
  "Condition",
  "AllergyIntolerance",
  "MedicationRequest",
  "DiagnosticReport",
  "ImagingStudy",
  "ServiceRequest",
] as const;
export type Kind = (typeof resources)[number];
type Json = Record<string, unknown>;
export type ClinicalItem = {
  id: string;
  kind: Kind;
  title: string;
  value: string;
  date: string;
  status: string;
  raw: Json;
};
function object(x: unknown): Json {
  return typeof x === "object" && x !== null && !Array.isArray(x)
    ? (x as Json)
    : {};
}
function text(x: unknown) {
  return typeof x === "string" ? x.trim() : "";
}
function concept(x: unknown): string {
  if (Array.isArray(x)) return x.map(concept).filter(Boolean).join(", ");
  const node = object(x);
  return (
    text(node.text) ||
    text(node.display) ||
    conceptCode(node.coding) ||
    text(node.code)
  );
}
function conceptCode(x: unknown) {
  if (!Array.isArray(x)) return "";
  for (const code of x) {
    const c = object(code);
    if (text(c.display) || text(c.code)) return text(c.display) || text(c.code);
  }
  return "";
}
const idPattern = /^[A-Za-z0-9.-]{1,64}$/;
function accepts(reference: string, id: string) {
  if (reference === "Patient/" + id) return true;
  const expected = new URL("/api/fhir/Patient/" + id, location.origin);
  return reference === expected.href || reference === expected.pathname;
}
function reading(raw: Json): string {
  const q = object(raw.valueQuantity);
  const quantity =
    typeof q.value === "number" && Number.isFinite(q.value)
      ? [text(q.comparator), q.value, text(q.unit) || text(q.code)]
          .filter((x) => x !== "")
          .join(" ")
      : "";
  return (
    quantity ||
    text(raw.valueString) ||
    concept(raw.valueCodeableConcept) ||
    (typeof raw.valueInteger === "number" && Number.isInteger(raw.valueInteger)
      ? String(raw.valueInteger)
      : "") ||
    (typeof raw.valueBoolean === "boolean" ? String(raw.valueBoolean) : "") ||
    concept(raw.dataAbsentReason)
  );
}
function measurement(raw: Json) {
  const components = Array.isArray(raw.component)
    ? raw.component.map((part) => {
        const component = object(part);
        const name = concept(component.code);
        const value = reading(component);
        return name && value ? name + " " + value : "";
      })
    : [];
  return [reading(raw), ...components].filter(Boolean).join(" · ");
}
function decode(raw: Json, kind: Kind, id: string): ClinicalItem {
  const ref = text(
    object(kind === "AllergyIntolerance" ? raw.patient : raw.subject).reference,
  );
  if (
    raw.resourceType !== kind ||
    !idPattern.test(text(raw.id)) ||
    !accepts(ref, id)
  )
    throw Error("mismatch");
  const title =
    concept(raw.code) ||
    concept(raw.medicationCodeableConcept) ||
    concept(raw.medicationReference) ||
    concept(raw.type) ||
    text(raw.description) ||
    concept(raw.serviceType) ||
    concept(raw.modality) ||
    text(raw.id);
  const dosage = Array.isArray(raw.dosageInstruction)
    ? raw.dosageInstruction
        .map((v) => text(object(v).text))
        .filter(Boolean)
        .join(" · ")
    : "";
  const value =
    kind === "Observation"
      ? measurement(raw)
      : text(raw.conclusion) ||
        dosage ||
        concept(raw.reasonCode) ||
        concept(raw.category);
  const date =
    [
      raw.effectiveDateTime,
      raw.effectiveInstant,
      object(raw.effectivePeriod).start,
      raw.issued,
      raw.authoredOn,
      raw.started,
      object(raw.period).start,
      raw.onsetDateTime,
      raw.recordedDate,
      raw.occurrenceDateTime,
    ]
      .map(text)
      .find(Boolean) ?? "";
  const verification = concept(raw.verificationStatus);
  const disqualified =
    Array.isArray(object(raw.verificationStatus).coding) &&
    (object(raw.verificationStatus).coding as unknown[])
      .map((c) => text(object(c).code))
      .find((code) => code === "entered-in-error" || code === "refuted");
  const status =
    disqualified ||
    text(raw.status) ||
    [concept(raw.clinicalStatus), verification].filter(Boolean).join(" · ");
  return { kind, id: text(raw.id), title, value, date, status, raw };
}
export function parsePage(input: unknown, kind: Kind, patient: string) {
  const b = object(input);
  if (
    b.resourceType !== "Bundle" ||
    b.type !== "searchset" ||
    (b.entry !== undefined && !Array.isArray(b.entry))
  )
    throw Error("invalid");
  const data = Array.isArray(b.entry) ? b.entry : [];
  if (data.length > 1000) throw Error("too_large");
  const ids = new Set<string>();
  const items: ClinicalItem[] = [];
  let warning = false;
  for (const entry of data) {
    const e = object(entry);
    if (object(e.search).mode === "include") continue;
    if (
      object(e.search).mode === "outcome" &&
      object(e.resource).resourceType === "OperationOutcome"
    ) {
      warning = true;
      continue;
    }
    const item = decode(object(e.resource), kind, patient);
    if (ids.has(item.id)) throw Error("duplicate");
    ids.add(item.id);
    items.push(item);
  }
  const partial =
    warning ||
    (typeof b.total === "number" && b.total > items.length) ||
    (Array.isArray(b.link) &&
      b.link.some((l) => object(l).relation === "next"));
  return { items, partial };
}
async function read(
  kind: Kind,
  id: string,
  source: Source,
  signal: AbortSignal,
) {
  if (!idPattern.test(id) || id === "." || id === "..") throw Error("invalid");
  if (source === "sample") return parsePage(synthetic(kind, id), kind, id);
  const access = accessToken();
  try {
    const params = new URLSearchParams({ patient: id, _count: "100" });
    const bytes = await fhirBytes(
      kind + "?" + params,
      signal,
      access,
      2 * 1024 * 1024,
    );
    signal.throwIfAborted();
    return parsePage(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
      kind,
      id,
    );
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error && error.message === "unauthorized") {
      unauthorized(access);
      throw Error("denied");
    }
    throw error;
  }
}
// Each patient/source boundary remounts this hook, destroying its in-memory client.
export function useClinical(patient: string, source: Source) {
  const [client] = useState(() => new QueryClient());
  useEffect(() => () => client.clear(), [client]);
  const queries = useQueries(
    {
      queries: resources.map((kind) => ({
        queryKey: ["emr", source, patient, kind],
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          read(kind, patient, source, signal),
        staleTime: 60000,
        gcTime: 0,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        networkMode: "always" as const,
      })),
    },
    client,
  );
  return resources.map((kind, i) => ({ kind, query: queries[i]! }));
}
