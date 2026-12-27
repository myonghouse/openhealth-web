import { useQuery, QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Action, Search, Source } from "../types";
import { PatientReader } from "./reader";

export const defaults: Search = {
  field: "name",
  query: "",
  descending: false,
  offset: 0,
};

// The keyed directory owns both the query cache and the underlying WASM index.
export function usePatients(source: Source) {
  const [client] = useState(() => new QueryClient());
  const [reader] = useState(() => new PatientReader(source));
  useEffect(
    () => () => {
      client.clear();
      reader.close();
    },
    [client, reader],
  );
  const [{ revision, action, criteria }, setRequest] = useState<{
    revision: number;
    action: Action;
    criteria: Search;
  }>({
    revision: 0,
    action: { ...defaults, type: "search" },
    criteria: defaults,
  });
  const [mobileDetail, setMobileDetail] = useState(false);
  // Every submitted action is fresh. No query key contains IDs, terms or tokens.
  const query = useQuery(
    {
      queryKey: ["patients", source, revision],
      queryFn: ({ signal }) => reader.read(action, signal),
      networkMode: "always",
      staleTime: Infinity,
      gcTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    client,
  );
  const error = query.error?.message;
  const cachedPage = query.data?.page ?? reader.directory(action);
  const loadingMore =
    query.isPending && (action.type === "scroll" || action.type === "more");
  const page =
    loadingMore && cachedPage
      ? { ...cachedPage, loadingMore: true }
      : cachedPage;
  const detail = query.data?.detail ?? reader.retainedDetail(action);
  function send(next: Action) {
    if (next.type !== "more" && next.type !== "scroll") {
      setMobileDetail(
        next.type === "select" ||
          ((next.type === "search" || next.type === "page") &&
            next.field === "id" &&
            !!next.query),
      );
    }
    setRequest((old) => ({
      revision: old.revision + 1,
      action: next,
      criteria:
        "field" in next
          ? next
          : next.type === "scroll" && next.reset
            ? { ...old.criteria, offset: 0 }
            : old.criteria,
    }));
  }
  function retry() {
    if (error === "denied" || error === "engine")
      send({ ...criteria, offset: 0, type: "search" });
    else send(action);
  }
  return {
    page,
    detail,
    error,
    pending:
      query.isPending && action.type !== "more" && action.type !== "scroll",
    criteria,
    send,
    retry,
    mobileDetail,
    setMobileDetail,
    selected: detail?.row.id ?? (action.type === "select" ? action.id : ""),
  };
}
