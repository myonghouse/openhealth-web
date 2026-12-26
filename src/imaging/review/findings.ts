import { seriesName } from "@/imaging/seriesName";
import { tr } from "@/i18n";
import { useState } from "react";
import type { Catalog, Point, Series, Stats } from "../engine";
export type Shape = "rect" | "ellipse" | "polygon";
export type Heat = "off" | "signal" | "deviation" | "band";
export type Finding = {
  id: string;
  reference: string;
  track: string;
  shape: Shape;
  points: Point[];
  first: number;
  last: number;
  anchor: number;
  label: string;
  note: string;
  status: string;
  low: number;
  high: number;
};
export type Profile = {
  area: number | null;
  ml: number | null;
  selected: number;
  count: number;
  frames: (Stats & { index: number; hits: number })[];
};
export type Filters = {
  heat: Heat;
  voi?: string;
  opacity: number;
  center: number;
  width: number;
};
export const statuses = ["검토 필요", "추적 중", "검토 완료"];
export const colors = ["#ffcb66", "#57e7db", "#9eafff"];
export const tint = (f: Finding) => colors[statuses.indexOf(f.status)];
export const unit = (s: Series) =>
  s.color
    ? tr("휘도")
    : s.modality === "PT"
      ? s.unit
      : !s.scout &&
          s.modality === "CT" &&
          (!s.tags.RescaleType || s.tags.RescaleType === "HU")
        ? "HU"
        : tr("신호");
export const caption = (s: Series) =>
  [s.date || tr("날짜 미상"), seriesName(s)].join(" · ");
export const middle = (s: Series) => Math.floor(s.dims[2] / 2);
export const key = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
export const region = (f?: Finding) =>
  f && { shape: f.shape, points: f.points, first: f.first, last: f.last };
export const inFrame = (f: Finding, i: number) => f.first <= i && i <= f.last;
export const bounds = (points: Point[]) => {
  const x = points.map((p) => p[0]),
    y = points.map((p) => p[1]);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
};
export function matches(a: Series, b: Series) {
  return (
    !a.video &&
    !b.video &&
    a.subject !== null &&
    b.subject === a.subject &&
    a.reference !== b.reference
  );
}
export function valid(points: Point[], shape: Shape) {
  const [x, y, r, b] = bounds(points);
  if (r - x < 1 || b - y < 1) return false;
  if (shape !== "polygon") return points.length === 2;
  return (
    points.length >= 3 &&
    Math.abs(
      points.reduce((sum, [a, b], i) => {
        const q = points[(i + 1) % points.length];
        return sum + a * q[1] - b * q[0];
      }, 0),
    ) >= 2
  );
}
type Changes = { past: Finding[][]; list: Finding[]; next: Finding[][] };
const reset: Changes = { past: [], list: [], next: [] };
export function useFindings() {
  const [state, set] = useState(reset);
  function commit(list: Finding[]) {
    set((prev) => ({
      past: [...prev.past.slice(-49), prev.list],
      list,
      next: [],
    }));
  }
  return {
    list: state.list,
    reset: () => set(reset),
    commit,
    edit: (f: Finding) =>
      commit(state.list.map((a) => (a.id === f.id ? f : a))),
    undo: state.past.length
      ? () =>
          set({
            past: state.past.slice(0, -1),
            list: state.past.at(-1)!,
            next: [state.list, ...state.next],
          })
      : undefined,
    redo: state.next.length
      ? () =>
          set({
            past: [...state.past, state.list],
            list: state.next[0],
            next: state.next.slice(1),
          })
      : undefined,
  };
}
export type Ledger = ReturnType<typeof useFindings>;
export function restore(raw: string, catalog: Catalog): Finding[] {
  const data = JSON.parse(raw);
  if (
    data?.format !== "openhealth-roi-v1" ||
    !Array.isArray(data.findings) ||
    data.findings.length > 500
  )
    throw Error();
  const ids = new Set<string>(),
    tracks = new Map<string, Series[]>();
  return data.findings.map((f: Finding) => {
    const meta = catalog.series.find(
      (s) => s.reference === f.reference && s.portable,
    );
    if (
      !meta ||
      ![f.id, f.track].every(
        (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(v),
      ) ||
      ids.has(f.id) ||
      !["ellipse", "rect", "polygon"].includes(f.shape) ||
      !Array.isArray(f.points) ||
      f.points.length > 256 ||
      f.points.some(
        (p) =>
          !Array.isArray(p) ||
          p.length !== 2 ||
          p.some((v, k) => !Number.isFinite(v) || v < 0 || v > meta.dims[k]),
      ) ||
      !valid(f.points, f.shape) ||
      ![f.first, f.last, f.anchor].every(Number.isInteger) ||
      f.first < 0 ||
      f.last >= meta.dims[2] ||
      f.anchor < f.first ||
      f.anchor > f.last ||
      typeof f.label !== "string" ||
      f.label.length > 60 ||
      typeof f.note !== "string" ||
      f.note.length > 1000 ||
      !statuses.includes(f.status) ||
      ![f.low, f.high].every((x) => Number.isFinite(x) && Math.abs(x) < 1e12) ||
      f.low > f.high
    )
      throw Error();
    const linked = tracks.get(f.track) ?? [];
    if (linked.some((s) => !matches(s, meta))) throw Error();
    ids.add(f.id);
    tracks.set(f.track, [...linked, meta]);
    const {
      id,
      reference,
      track,
      shape,
      points,
      first,
      last,
      anchor,
      label,
      note,
      status,
      low,
      high,
    } = f;
    return {
      id,
      reference,
      track,
      shape,
      points,
      first,
      last,
      anchor,
      label,
      note,
      status,
      low,
      high,
    };
  });
}
