import type { CameraSettings } from "./CameraControls";
import { tr } from "@/i18n";
import { useState, useCallback, useEffect, useRef } from "react";
import {
  Engine,
  messages,
  type Catalog,
  type Mark,
  type Options,
  type Triple,
  type Point,
} from "../engine";
import { useFindings } from "../review/findings";

export type SeriesState = {
  position: Triple;
  opts: Options;
  layout: string;
  transform: Triple;
  camera: Point;
  settings: CameraSettings;
  bookmarks: number[];
  rate: number;
  range: [number, number];
};
export type VideoState = { time: number; marks: number[]; rate: number };
type Session = {
  videos: Map<number, VideoState>;
  catalog: Catalog;
  engine: Engine;
  revision: number;
  views: Map<number, SeriesState>;
};
export type RemoteSeries = { files: File[]; ids: string[][] };
export function useStudy(remoteSeries?: RemoteSeries) {
  const ledger = useFindings();
  const [originals, setOriginals] = useState<File[]>([]);
  const [annotations, setAnnotations] = useState<Record<number, Mark[]>>({});
  const [study, setStudy] = useState<Session>(),
    [series, select] = useState(0);
  const [progress, setProgress] = useState(""),
    [error, setError] = useState("");
  const active = useRef<Engine | null>(null),
    pending = useRef<Engine | null>(null),
    revision = useRef(0);
  const fail = useCallback((code: string) => {
    if (code !== "closed") setError(messages[code] || messages.engine);
  }, []);
  const load = useCallback(
    async (files?: File[], remote?: string[][], sample = "demo") => {
      if (files && !files.length) return;
      pending.current?.close();
      const engine = new Engine();
      pending.current = engine;
      setError("");
      setProgress(files ? tr("영상 읽는 중…") : tr("합성 검사 생성 중…"));
      try {
        const catalog = await engine.request<Catalog>(
          { op: files ? "catalog" : sample, remote },
          files,
          (n) => {
            if (pending.current === engine)
              setProgress(n + " / " + files!.length);
          },
        );
        if (pending.current !== engine) return;
        // Commit only a fully decoded replacement. A failed selection leaves the
        // previous engine, markings, viewing position and original files intact.
        active.current?.close();
        active.current = engine;
        pending.current = null;
        setOriginals([]);
        setAnnotations({});
        ledger.reset();
        select(0);
        setProgress("");
        setStudy({
          engine,
          catalog,
          revision: ++revision.current,
          views: new Map(),
          videos: new Map(),
        });
        if (files && !remote && !catalog.skipped && files.length <= 4096) {
          for (const file of files) {
            if (
              active.current !== engine ||
              (await file.slice(128, 132).text()) !== "DICM"
            )
              return;
          }
          if (active.current === engine) setOriginals(files);
        }
      } catch (e) {
        if (pending.current === engine) {
          pending.current = null;
          engine.close();
          setProgress("");
          fail(String(e));
        }
      }
    },
    [fail],
  );
  useEffect(() => {
    if (remoteSeries) void load(remoteSeries.files, remoteSeries.ids);
    else void load();
    return () => {
      pending.current?.close();
      pending.current = null;
      active.current?.close();
      active.current = null;
    };
  }, [load, remoteSeries]);
  return {
    ledger,
    originals,
    annotations,
    setAnnotations,
    study,
    setStudy,
    series,
    select,
    progress,
    error,
    setError,
    fail,
    load,
  };
}
