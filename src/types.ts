export const fields = {
  name: "이름",
  identifier: "식별자",
  id: "FHIR ID",
} as const;
export type Field = keyof typeof fields;
export type Source = "sample" | "api";
export type Summary = {
  id: string;
  name: string;
  identifier: string;
  birth: string;
  gender: string;
  active: boolean | null;
};
export type Detail = {
  row: Summary;
  phone: string | null;
  address: string;
  updated: string;
  identifiers: { system: string; value: string }[];
  json: string;
};
export type Page = {
  rows: Summary[];
  count: number;
  loaded: number;
  total: number;
  hasMore: boolean;
  loadingMore?: boolean;
  moreError?: string;
  windowStart?: number;
  windowEnd?: number;
};
export const pageSize = 7;
export type Search = {
  field: Field;
  query: string;
  offset: number;
  descending: boolean;
};
export type Action =
  | ({ type: "search" | "page" } & Search)
  | { type: "select"; id: string }
  | { type: "more" }
  | { type: "scroll"; offset: number; reset?: boolean; visible?: number };
export type Reply = { page?: Page; detail?: Detail; error?: string };
