import init, { PatientIndex } from "./wasm/health";
import { sampleBundle } from "./sample";
import {
  pageSize,
  type Action,
  type Detail,
  type Page,
  type Reply,
  type Source,
} from "./types";

const ready = init()
  .then(() => new PatientIndex())
  .catch(() => null);
// A source change tears down this worker, including its entire WASM instance.
let sampleLoaded = false;
const limit = 16 * 1024 * 1024;
let current: { seq: number; controller: AbortController } | undefined;

async function request(path: string, signal: AbortSignal, access?: string) {
  const response = await fetch("/api/fhir/Patient" + path, {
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

async function run(
  source: Source,
  action: Action,
  signal: AbortSignal,
  access?: string,
): Promise<Reply> {
  const index = await ready;
  if (!index) throw new Error("engine");
  function call<T>(command: object, payload: Uint8Array = new Uint8Array()): T {
    signal.throwIfAborted();
    const result = JSON.parse(index!.execute(JSON.stringify(command), payload));
    if (result.error) throw new Error(result.error);
    return result.data;
  }
  if (action.type === "select") {
    const { id } = action;
    const detail =
      source === "api"
        ? call<Detail>(
            { op: "inspect", id },
            await request("/" + encodeURIComponent(id), signal, access),
          )
        : call<Detail>({ op: "detail", id });
    return { detail };
  }
  const { query, field, descending, offset } = action;
  if (action.type === "search" && source === "sample" && !sampleLoaded) {
    call({ op: "load" }, sampleBundle());
    sampleLoaded = true;
  }
  if (action.type === "search" && source === "api") {
    call({ op: "clear" });
    if (field === "id" && query) {
      if (
        !/^[A-Za-z0-9.-]{1,64}$/.test(query) ||
        query === "." ||
        query === ".."
      )
        throw new Error("invalid_id");
      const detail = call<Detail>(
        { op: "inspect", id: query },
        await request("/" + encodeURIComponent(query), signal, access),
      );
      return {
        page: { rows: [detail.row], count: 1, total: 1, loaded: 1 },
        detail,
      };
    }
    const path = query ? "?" + new URLSearchParams({ [field]: query }) : "";
    call({ op: "load" }, await request(path, signal, access));
  }
  const page = call<Page>({
    op: "page",
    field,
    query: source === "api" ? "" : query,
    offset,
    limit: pageSize,
    descending,
  });
  const detail = page.rows.length
    ? call<Detail>({ op: "detail", id: page.rows[0].id })
    : undefined;
  return { page, detail };
}

self.onmessage = async ({
  data,
}: {
  data:
    | { cancel: number }
    | { source: Source; action: Action; seq: number; access?: string };
}) => {
  if ("cancel" in data) {
    if (current?.seq === data.cancel) current.controller.abort();
    return;
  }
  current?.controller.abort();
  const controller = new AbortController();
  current = { seq: data.seq, controller };
  let reply: Reply;
  try {
    reply = await run(data.source, data.action, controller.signal, data.access);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (
      (code === "denied" || code === "unauthorized") &&
      !controller.signal.aborted
    ) {
      (await ready)?.execute('{"op":"clear"}', new Uint8Array());
    }
    reply = {
      error:
        error instanceof DOMException && error.name === "TimeoutError"
          ? "timeout"
          : /^(engine|invalid_\w+|too_large|not_found|denied|unauthorized|duplicate_id|id_mismatch|outcome|http_\d+)$/.test(
                code,
              )
            ? code
            : "connection",
    };
  }
  if (current?.controller === controller) current = undefined;
  if (!controller.signal.aborted) self.postMessage({ ...reply, seq: data.seq });
};
