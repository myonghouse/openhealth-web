import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Series, Triple } from "../engine";
import type { SeriesState } from "./useStudy";

import { interval } from "@openhealth/imaging/dicom";
export { timestamp, interval } from "@openhealth/imaging/dicom";
export function useCine(
  meta: Series,
  index: number,
  move: Dispatch<SetStateAction<Triple>>,
  previous?: SeriesState,
) {
  const depth = meta.dims[2];
  const grid = useRef<HTMLDivElement>(null);
  const [playing, play] = useState(false);
  const [rate, setRate] = useState(previous?.rate ?? 0);
  const [bookmarks, mark] = useState<number[]>(previous?.bookmarks ?? []);
  const [range, setRange] = useState<[number, number]>(
    previous?.range ?? meta.trim ?? [0, depth - 1],
  );
  const tick = useCallback(
    (by: number) => {
      move(([x, y, z]) => [x, y, (z + depth + by) % depth]);
    },
    [depth, move],
  );
  const seek = (z: number) => {
    play(false);
    move(([x, y]) => [x, y, z]);
  };
  const toggle = () =>
    mark((v) =>
      v.includes(index)
        ? v.filter((x) => x !== index)
        : [...v, index].sort((a, b) => a - b),
    );
  useEffect(() => {
    if (!playing) return;
    const [start, end] = range;
    if (index < start || index > end) {
      move(([x, y]) => [x, y, start]);
      return;
    }
    if (start === end) {
      play(false);
      return;
    }
    let handle: number;
    const advance = () => {
      if (
        document.hidden ||
        grid.current?.querySelector("canvas:not([data-rendered])")
      ) {
        handle = window.setTimeout(advance, 16);
        return;
      }
      move(([x, y, z]) => [x, y, z < start || z >= end ? start : z + 1]);
    };
    handle = window.setTimeout(
      advance,
      Math.max(16, interval(meta, index, rate, end)),
    );
    return () => clearTimeout(handle);
  }, [playing, index, meta, rate, range, move]);
  return {
    grid,
    playing,
    play,
    tick,
    seek,
    rate,
    setRate,
    bookmarks,
    toggle,
    range,
    setRange,
  };
}
