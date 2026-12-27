import { cursorKey, fhirBytes, nextFhirPath } from "./lib/fhir";
import init, { PatientIndex } from "./wasm/health";
import { sampleBundle } from "./sample";
import {
  pageSize,
  type Action,
  type Detail,
  type Page,
  type Reply,
  type Search,
  type Source,
} from "./types";

let index: PatientIndex | undefined;
const ready = init()
  .then(() => {
    index = new PatientIndex();
  })
  .catch(() => undefined);
// A source change tears down this worker, including its entire WASM instance.
let sampleLoaded = false;
type RemotePages = {
  next?: string;
  seen: Set<string>;
  loaded: number;
  empty: number;
  issue?: string;
};
let remote: RemotePages | undefined;
let currentSearch: Search | undefined;
const maxPages = 200;
const maxScrollRows = 98;
let current: { seq: number; controller: AbortController } | undefined;

const request = (path: string, signal: AbortSignal, access?: string) =>
  fhirBytes("Patient" + path, signal, access);

async function run(
  source: Source,
  action: Action,
  signal: AbortSignal,
  access?: string,
): Promise<Reply> {
  await ready;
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
  function local(search: Search, offset: number, limit: number) {
    return call<Page>({
      op: "page",
      field: search.field,
      query: source === "api" ? "" : search.query,
      offset,
      limit,
      descending: search.descending,
    });
  }
  async function fetchPage(path: string, state?: RemotePages) {
    const bytes = await fhirBytes(path, signal, access);
    signal.throwIfAborted();
    const bundle: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    const result = call<{ loaded: number }>(
      { op: state ? "append" : "load" },
      bytes,
    );
    const seen = state?.seen ?? new Set<string>();
    seen.add(cursorKey(path));
    const empty =
      result.loaded === (state?.loaded ?? 0) ? (state?.empty ?? 0) + 1 : 0;
    let next: string | undefined, issue: string | undefined;
    try {
      next = nextFhirPath(bundle, "Patient", path);
      if (next && seen.has(cursorKey(next))) issue = "invalid_page";
      if (next && (seen.size >= maxPages || empty >= 3))
        issue = "too_many_pages";
    } catch {
      issue = "invalid_page";
    }
    remote = {
      next: issue ? undefined : next,
      seen,
      loaded: result.loaded,
      empty,
      issue,
    };
  }
  if (action.type === "more" || action.type === "scroll") {
    const search = currentSearch;
    if (!search) throw Error("invalid_page");
    const scroll = action.type === "scroll";
    if (scroll && action.reset) search.offset = 0;
    const offset = scroll ? (action.reset ? 0 : action.offset) : search.offset;
    if (
      remote?.next &&
      (!scroll ||
        (!action.reset &&
          action.visible === undefined &&
          offset >= remote.loaded))
    ) {
      try {
        await fetchPage(remote.next, remote);
      } catch (error) {
        signal.throwIfAborted();
        const code = error instanceof Error ? error.message : "connection";
        if (code === "denied" || code === "unauthorized") throw error;
        remote.issue = [
          "too_large",
          "duplicate_id",
          "invalid_bundle",
          "invalid_id",
        ].includes(code)
          ? code
          : "connection";
        if (remote.issue !== "connection") remote.next = undefined;
      }
    }
    signal.throwIfAborted();
    // Always recompute the visible window after a merge. New rows can
    // sort ahead of already rendered patients. Keep at most 98 rows in the DOM.
    const end = scroll
      ? (action.visible ?? offset + pageSize)
      : offset + pageSize;
    const start = scroll
      ? Math.max(0, Math.min(offset + pageSize, end) - maxScrollRows)
      : offset;
    const page = local(
      search,
      start,
      Math.max(1, Math.min(maxScrollRows, end - start)),
    );
    page.hasMore = end < page.count || !!remote?.next;
    if (scroll) {
      page.windowStart = start;
      page.windowEnd = Math.min(page.count, end);
    }
    page.moreError = remote?.issue;
    return { page };
  }
  const { query, field, descending, offset } = action;
  if (action.type === "search") {
    remote = undefined;
    currentSearch = undefined;
  }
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
        page: {
          rows: [detail.row],
          count: 1,
          total: 1,
          loaded: 1,
          hasMore: false,
        },
        detail,
      };
    }
    const path = query ? "?" + new URLSearchParams({ [field]: query }) : "";
    await fetchPage("Patient" + path);
  }
  currentSearch = { field, query, offset, descending };
  const page = local(currentSearch, offset, pageSize);
  const detail = page.rows.length
    ? call<Detail>({ op: "detail", id: page.rows[0].id })
    : undefined;
  return {
    page: {
      ...page,
      hasMore: offset + page.rows.length < page.count || !!remote?.next,
      moreError: remote?.issue,
    },
    detail,
  };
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
      currentSearch = undefined;
      index?.execute('{"op":"clear"}', new Uint8Array());
      remote = undefined;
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
