import { useLayoutEffect, useRef, useState } from "react";
import {
  save,
  type Engine,
  type Series,
  type Options,
  type Triple,
} from "./engine";
import type { Task } from "@openhealth/imaging/analysis";
import type { AnalysisCommand, Report, Prepared } from "./analysisWorker";

const errors: Record<string, string> = {
  cancel: "취소됨",
  mask_limit: "다른 시리즈의 분할 결과를 지운 뒤 다시 시도하세요.",
  busy: "앞선 작업이 끝날 때까지 기다려 주세요.",
  orientation: "표준 축상 CT만 지원합니다. 최대 64 Mi voxels입니다.",
  identity: "현재 시리즈의 좌표와 일치하지 않는 결과입니다.",
  protocol: "AI 파일의 버전, 길이 또는 내용이 올바르지 않습니다.",
};
export function saveAnalysis(
  bytes: Uint8Array<ArrayBuffer>,
  type: "request" | "result",
) {
  save(
    new Blob([bytes], { type: "application/octet-stream" }),
    "openhealth-" + type + ".ohai",
  );
}
export function useAnalysis(
  engine: Engine,
  meta: Series,
  opts: Options,
  position: Triple,
  patch: (o: Partial<Options>) => void,
  pause: () => void,
) {
  const { series, start, end } = opts;
  const [kind, setKind] = useState<Task>(
    () => engine.reports.get(series)?.kind ?? "lung",
  );
  const [models, setModels] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<Report | undefined>(() =>
    engine.reports.get(series),
  );
  const generation = useRef(0);
  const cancelled = useRef(false);
  const [committing, setCommitting] = useState(false);
  function cancel() {
    if (committing) return;
    cancelled.current = true;
    void engine.request({ op: "cancel", series }).catch(() => {});
  }
  const revision = useRef(opts.revision ?? 0);
  useLayoutEffect(() => {
    setBusy(false);
    setStatus("");
    const saved = engine.reports.get(series);
    setResult(saved);
    setKind(saved?.kind ?? "lung");
    return () => {
      generation.current++;
      void engine.request({ op: "cancel", series }).catch(() => {});
    };
  }, [engine, series]);
  function select(next: Task) {
    setKind(next);
    setModels([]);
    setStatus("");
  }
  async function run(op: AnalysisCommand["op"] | "clear_segment", file?: File) {
    if (busy) return;
    const id = ++generation.current;
    cancelled.current = false;
    setCommitting(op === "clear_segment");
    pause();
    setBusy(true);
    setStatus(op === "infer" ? "모델 준비 중…" : "AI 파일 처리 중…");
    try {
      if (op === "clear_segment") {
        await engine.commitReport(series);
        if (generation.current === id) {
          setResult(undefined);
          setStatus("");
          patch({ segmented: false, revision: ++revision.current });
        }
        return;
      }
      const command: AnalysisCommand = {
        op,
        kind,
        meta,
        models: op === "infer" ? models : [],
        position,
        start,
        end,
        series,
        file,
      };
      const prepared = await engine.request<Prepared>(
        command,
        undefined,
        (n) => {
          if (generation.current === id)
            setStatus(n + " / " + (end - start + 1));
        },
      );
      if (generation.current !== id) return;
      if (cancelled.current) throw "cancel";
      if ("archive" in prepared) {
        saveAnalysis(prepared.archive, "request");
        setStatus("AI 요청 파일을 생성했습니다.");
        return;
      }
      setCommitting(true);
      await engine.commitReport(series, prepared);
      if (generation.current !== id) return;
      const r = prepared.report;
      if (kind !== r.kind) {
        setKind(r.kind);
        setModels([]);
      }
      setResult(r);
      setStatus("");
      patch({
        segmented: r.count > 0,
        mask: false,
        start: r.start,
        end: r.end,
        revision: ++revision.current,
      });
    } catch (error) {
      if (generation.current === id)
        setStatus(
          errors[String(error)] ??
            "분석 실패 · 모델 종류와 메모리를 확인하세요.",
        );
    } finally {
      if (generation.current === id) {
        setBusy(false);
        setCommitting(false);
      }
    }
  }
  return {
    kind,
    select,
    models,
    setModels,
    busy,
    status,
    result,
    run,
    cancel,
    committing,
  };
}
