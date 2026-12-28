import { useChartClient } from "./queryState";
import {
  type QueryClient,
  useInfiniteQuery,
  type InfiniteData,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { accessToken, unauthorized } from "@/auth/session";
import { cursorKey, fhirBytes, nextFhirPath } from "@/lib/fhir";
import type { Source } from "../types";
import { synthetic } from "./synthetic";

import {
  resources,
  idPattern,
  patientField,
  patientSearch,
} from "../lib/fhirR4";
export { resources };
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
export const pageSize = 100;
export const maxPages = 10;
export const maxItems = pageSize * maxPages;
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
  const ref = text(object(raw[patientField[kind]]).reference);
  if (
    raw.resourceType !== kind ||
    typeof raw.id !== "string" ||
    !idPattern.test(raw.id) ||
    raw.id === "." ||
    raw.id === ".." ||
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
export function parsePage(
  input: unknown,
  kind: Kind,
  patient: string,
  priorIds: readonly string[] = [],
) {
  const b = object(input);
  if (
    b.resourceType !== "Bundle" ||
    b.type !== "searchset" ||
    (b.entry !== undefined && !Array.isArray(b.entry))
  )
    throw Error("invalid");
  const data = Array.isArray(b.entry) ? b.entry : [];
  if (data.length > 1000) throw Error("too_large");
  const ids = new Set(priorIds);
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
    if (ids.size >= maxItems) throw Error("too_large");
    ids.add(item.id);
    items.push(item);
  }
  return {
    items,
    partial: warning,
    total:
      typeof b.total === "number" &&
      Number.isSafeInteger(b.total) &&
      b.total >= 0
        ? b.total
        : undefined,
  };
}
async function read(
  kind: Kind,
  id: string,
  source: Source,
  signal: AbortSignal,
  path: string,
  priorIds: readonly string[],
) {
  if (!idPattern.test(id) || id === "." || id === "..") throw Error("invalid");
  if (source === "sample")
    return { ...parsePage(synthetic(kind, id), kind, id), next: undefined };
  const access = accessToken();
  try {
    const bytes = await fhirBytes(path, signal, access, 2 * 1024 * 1024);
    signal.throwIfAborted();
    const body: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    const parsed = parsePage(body, kind, id, priorIds);
    try {
      return { ...parsed, next: nextFhirPath(body, kind, path, id) };
    } catch {
      // Keep a valid current page while refusing an unsafe or malformed cursor.
      return { ...parsed, next: undefined, partial: true };
    }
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
  const client = useChartClient();
  const encounter = useResource("Encounter", patient, source, client);
  const observation = useResource("Observation", patient, source, client);
  const condition = useResource("Condition", patient, source, client);
  const allergy = useResource("AllergyIntolerance", patient, source, client);
  const medication = useResource("MedicationRequest", patient, source, client);
  const report = useResource("DiagnosticReport", patient, source, client);
  const imaging = useResource("ImagingStudy", patient, source, client);
  const service = useResource("ServiceRequest", patient, source, client);
  return [
    encounter,
    observation,
    condition,
    allergy,
    medication,
    report,
    imaging,
    service,
  ];
}
type Cursor = { path: string; seen: string[]; previous: string[] };
type Page = ReturnType<typeof parsePage> & {
  next?: string;
  continuation?: Cursor;
};
function useResource(
  kind: Kind,
  patient: string,
  source: Source,
  client: QueryClient,
) {
  const initialPageParam: Cursor = {
    path:
      kind +
      "?" +
      new URLSearchParams({
        [patientSearch]: patient,
        _count: String(pageSize),
      }),
    seen: [],
    previous: [],
  };
  const query = useInfiniteQuery<
    Page,
    Error,
    InfiniteData<Page, Cursor>,
    readonly unknown[],
    Cursor
  >(
    {
      queryKey: ["emr", source, patient, kind],
      initialPageParam,
      // TanStack calls getNextPageParam during observer updates. Construct the
      // continuation once per response instead of scanning all pages on render.
      queryFn: async ({ signal, pageParam }): Promise<Page> => {
        const page = await read(
          kind,
          patient,
          source,
          signal,
          pageParam.path,
          pageParam.seen,
        );
        if (!page.next) return page;
        const previous = [...pageParam.previous, cursorKey(pageParam.path)];
        if (previous.includes(cursorKey(page.next)))
          return { ...page, partial: true };
        if (
          previous.length >= maxPages ||
          pageParam.seen.length + page.items.length >= maxItems
        )
          return page;
        return {
          ...page,
          continuation: {
            path: page.next,
            previous,
            seen: [...pageParam.seen, ...page.items.map((item) => item.id)],
          },
        };
      },
      getNextPageParam: (page) => page.continuation,
      staleTime: 60000,
    },
    client,
  );
  const pages = query.data?.pages ?? [];
  const deniedPage =
    query.isFetchNextPageError && query.error?.message === "denied";
  const hide = deniedPage || (query.isError && !query.isFetchNextPageError);
  const items = useMemo(
    () => (hide ? [] : (query.data?.pages.flatMap((page) => page.items) ?? [])),
    [hide, query.data],
  );
  const atLimit =
    !!pages.at(-1)?.next &&
    (items.length >= maxItems || pages.length >= maxPages);
  return {
    kind,
    query,
    reset: () => client.resetQueries({ queryKey: ["emr", source, patient] }),
    retryPage: () =>
      deniedPage
        ? client.resetQueries({
            queryKey: ["emr", source, patient, kind],
            exact: true,
          })
        : query.fetchNextPage({ cancelRefetch: false }),
    items,
    partial:
      pages.some((page) => page.partial) ||
      !!query.hasNextPage ||
      atLimit ||
      (pages.at(-1)?.total !== undefined &&
        pages.at(-1)!.total! > (deniedPage ? 0 : items.length)),
    atLimit,
  };
}
