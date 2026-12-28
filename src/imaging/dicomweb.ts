import { accessToken, unauthorized } from "@/auth/session";
// DICOMweb is deliberately same-origin. Use an authenticated reverse proxy in deployment.
type Tags = Record<string, { Value?: unknown[] }>;
const root = "/dicom-web",
  limit = 4096;
export type Remote = { uid: string; info: string };
const read = (tags: Tags, key: string) => String(tags[key]?.Value?.[0] ?? "");
function uid(s: string) {
  if (!/^[0-9]+(?:\.[0-9]+)+$/.test(s) || s.length > 64) throw Error("UID");
  return s;
}
async function dicomFetch(path: string, init: RequestInit) {
  const access = accessToken(init.method === "POST" ? "store" : "pacs");
  const headers = new Headers(init.headers);
  if (access) headers.set("Authorization", "Bearer " + access);
  const response = await fetch(path, {
    ...init,
    referrerPolicy: "no-referrer",
    headers,
    credentials: access ? "omit" : "same-origin",
  });
  if (response.status === 401) unauthorized(access);
  return response;
}
async function query(path: string, signal: AbortSignal) {
  const response = await dicomFetch(root + path, {
    signal,
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/dicom+json" },
  });
  if (response.status === 204) return [];
  if (!response.ok || response.headers.has("warning")) throw Error("QIDO");
  const result: Tags[] = await response.json();
  if (!Array.isArray(result) || result.length > limit) throw Error("limit");
  return result;
}
export async function studies(id: string, signal: AbortSignal) {
  const params = new URLSearchParams({ limit: "50" });
  if (id) params.set("StudyInstanceUID", uid(id));
  return (await query("/studies?" + params, signal)).map((t) => ({
    uid: uid(read(t, "0020000D")),
    info: [read(t, "00080020"), read(t, "00080061")].join(" "),
  }));
}
export async function series(study: string, signal: AbortSignal) {
  return (await query("/studies/" + uid(study) + "/series", signal)).map(
    (t) => ({
      uid: uid(read(t, "0020000E")),
      info: [read(t, "00080060"), "Series " + read(t, "00200011")].join(" "),
    }),
  );
}
function unwrap(bytes: Uint8Array, type: string) {
  if (/^application\/dicom(?:;|$)/i.test(type)) return bytes;
  const boundary = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(type);
  if (!boundary || !/^multipart\/related/i.test(type)) throw Error("MIME");
  const marker = "--" + (boundary[1] || boundary[2]);
  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 8192));
  const start = header.indexOf("\r\n\r\n");
  if (!header.startsWith(marker + "\r\n") || start < 0) throw Error("MIME");
  const end = new TextEncoder().encode("\r\n" + marker);
  for (let i = start + 4; i <= bytes.length - end.length; i++) {
    if (bytes[i] === 13 && end.every((x, k) => x === bytes[i + k])) {
      if (bytes[i + end.length] !== 45 || bytes[i + end.length + 1] !== 45)
        throw Error("MIME");
      return bytes.subarray(start + 4, i);
    }
  }
  throw Error("MIME");
}
export async function retrieve(
  study: string,
  series: string,
  signal: AbortSignal,
  progress: (text: string) => void,
  instanceUid?: string,
) {
  const path =
    "/studies/" + uid(study) + "/series/" + uid(series) + "/instances";
  const refs: Tags[] =
    instanceUid === undefined
      ? await query(path, signal)
      : [{ "00080018": { Value: [uid(instanceUid)] } }];
  if (!refs.length) throw Error("empty");
  const ids: string[][] = [];
  const files: File[] = [];
  let size = 0;
  for (const tags of refs) {
    const instance = uid(read(tags, "00080018"));
    const response = await dicomFetch(root + path + "/" + instance, {
      signal,
      cache: "no-store",
      redirect: "error",
      headers: {
        Accept:
          'multipart/related; type="application/dicom"; transfer-syntax=*',
      },
    });
    if (
      !response.ok ||
      !response.body ||
      Number(response.headers.get("Content-Length")) > 129 * 1024 * 1024
    )
      throw Error("WADO");
    const reader = response.body.getReader(),
      chunks: BlobPart[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      length += value.length;
      if (size > 512 * 1024 * 1024 || length > 129 * 1024 * 1024) {
        await reader.cancel();
        throw Error("limit");
      }
      chunks.push(value as Uint8Array<ArrayBuffer>);
    }
    const bytes = unwrap(
      new Uint8Array(await new Blob(chunks).arrayBuffer()),
      response.headers.get("content-type") || "",
    );
    ids.push([study, series, instance]);
    files.push(
      new File([bytes as Uint8Array<ArrayBuffer>], "instance.dcm", {
        type: "application/dicom",
      }),
    );
    progress(files.length + " / " + refs.length);
  }
  return { files, ids };
}
export async function store(files: File[], signal: AbortSignal) {
  if (
    !files.length ||
    files.length > limit ||
    files.reduce((n, f) => n + f.size, 0) > 512 * 1024 * 1024
  )
    throw Error("limit");
  const boundary = "openhealth-" + crypto.randomUUID();
  const body: BlobPart[] = [];
  for (const file of files) {
    if ((await file.slice(128, 132).text()) !== "DICM") throw Error("Part 10");
    body.push(
      "--" + boundary + "\r\nContent-Type: application/dicom\r\n\r\n",
      file,
      "\r\n",
    );
  }
  body.push("--" + boundary + "--\r\n");
  const response = await dicomFetch(root + "/studies", {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "Content-Type":
        'multipart/related; type="application/dicom"; boundary=' + boundary,
      Accept: "application/dicom+json",
    },
    body: new Blob(body),
  });
  if (response.status !== 200) throw Error("STOW");
  const result: Tags = await response.json();
  if (
    result["00081198"]?.Value?.length ||
    result["00081199"]?.Value?.length !== files.length
  )
    throw Error("partial");
}
