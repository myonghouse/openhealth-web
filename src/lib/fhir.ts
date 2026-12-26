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
  const mime = response.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (
    !response.body ||
    !["application/fhir+json", "application/json"].includes(mime ?? "")
  )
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
