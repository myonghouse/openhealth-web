import { r4Versions } from "./fhirR4";

export function supportsR4Media(contentType: string | null) {
  const [mime, ...params] = (contentType ?? "").split(";");
  if (
    !["application/fhir+json", "application/json"].includes(
      mime.trim().toLowerCase(),
    )
  )
    return false;
  const versions = params.filter((p) => /^\s*fhirVersion\s*(?:=|$)/i.test(p));
  if (!versions.length) return true;
  const match = /^\s*fhirVersion\s*=\s*(?:"([0-9.]+)"|([0-9.]+))\s*$/i.exec(
    versions[0],
  );
  return (
    versions.length === 1 &&
    !!match &&
    r4Versions.includes(match[1] ?? match[2])
  );
}

export async function fhirBytes(
  path: string,
  signal: AbortSignal,
  access?: string,
  limit = 16 * 1024 * 1024,
) {
  if (import.meta.env.VITE_PUBLIC_DEMO === "true") throw Error("demo_only");
  const response = await fetch("/api/fhir/" + path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: access ? "omit" : "same-origin",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: {
      Accept: "application/fhir+json",
      ...(access ? { Authorization: "Bearer " + access } : {}),
    },
  });
  if (response.status === 401) throw new Error("unauthorized");
  if (response.status === 403) throw new Error("denied");
  if (response.status === 404) throw new Error("not_found");
  if (!response.ok) throw new Error("http_" + response.status);
  if (!response.body || !supportsR4Media(response.headers.get("content-type")))
    throw new Error("invalid_response");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error("too_large");
    }
    chunks.push(value);
  }
  const payload = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    payload.set(chunk, at);
    at += chunk.length;
  }
  return payload;
}

// A continuation is an opaque server cursor. Only read it from this search
// endpoint or the FHIR base (some servers use /?_getpages=...).
export function nextFhirPath(
  bundle: unknown,
  resource: string,
  previousPath: string,
  patient?: string,
): string | undefined {
  const invalid = (): never => {
    throw Error("invalid_page");
  };
  const links = (bundle as { link?: unknown } | null)?.link;
  if (links === undefined) return;
  if (!Array.isArray(links)) return invalid();
  const next = links.filter((link) => link?.relation === "next");
  if (!next.length) return;
  const raw: unknown = next[0]?.url;
  if (
    next.length !== 1 ||
    typeof raw !== "string" ||
    !raw ||
    raw.length > 8192 ||
    /[\s\\#\u0000-\u001f]/.test(raw) ||
    raw.startsWith("//")
  )
    return invalid();
  const base = new URL("/api/fhir/", location.origin);
  const previous = new URL(previousPath, base);
  let url: URL;
  try {
    url = new URL(raw, previous);
  } catch {
    return invalid();
  }
  if (
    url.origin !== base.origin ||
    url.username ||
    url.password ||
    !url.search ||
    url.href === previous.href ||
    (url.pathname !== base.pathname + resource &&
      url.pathname !== base.pathname)
  )
    return invalid();
  for (const [key, value] of url.searchParams) {
    if (/^(access_token|refresh_token|id_token|authorization)$/i.test(key))
      return invalid();
    if (
      patient &&
      /^(patient|subject)(:Patient)?$/.test(key) &&
      value !== patient &&
      value !== "Patient/" + patient
    )
      return invalid();
  }
  return url.pathname.slice(base.pathname.length) + url.search;
}

// Normalize only for loop detection. Fetch the original cursor unchanged.
export function cursorKey(path: string) {
  const url = new URL(path, new URL("/api/fhir/", location.origin));
  const entries = [...url.searchParams.entries()].sort(
    ([a, av], [b, bv]) => a.localeCompare(b) || av.localeCompare(bv),
  );
  return url.pathname + "?" + new URLSearchParams(entries).toString();
}
