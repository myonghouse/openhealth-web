import type { Imaging } from "../imaging-wasm/imaging";
import type { Series, Triple } from "./engine";
import {
  sourceGrid,
  describeMask,
  maxResultBytes,
  readResult,
  writeRequest,
  writeResult,
  type Candidate,
  type Task,
} from "@openhealth/imaging/analysis";

export type AnalysisCommand = {
  op: "infer" | "ai_request" | "ai_import";
  meta: Series;
  series: number;
  kind: Task;
  start: number;
  end: number;
  position: Triple;
  models: File[];
  file?: File;
};
export type Report = {
  kind: Task;
  start: number;
  end: number;
  count: number;
  focus: Triple | null;
  imported: boolean;
  candidates: Candidate[];
  archive?: Uint8Array<ArrayBuffer>;
};
export type Prepared =
  { archive: Uint8Array<ArrayBuffer> } | { report: Report; mask: Uint8Array };
export async function processAnalysis(
  core: Imaging,
  cmd: AnalysisCommand,
  progress: (n: number) => void,
  signal: AbortSignal,
): Promise<Prepared> {
  const { series, meta, start, end, kind, position } = cmd;
  signal.throwIfAborted();
  if (cmd.op === "ai_request") {
    const plan = { ...sourceGrid(meta), start, end, kind, position };
    const empty = new Uint8Array();
    const archive = await writeRequest(
      plan,
      (index) =>
        core.execute(JSON.stringify({ op: "hu", series, index }), empty),
      { signal, progress },
    );
    signal.throwIfAborted();
    return { archive };
  }
  let report: Report, mask: Uint8Array;
  if (cmd.op === "ai_import") {
    const source = sourceGrid(meta);
    if (!cmd.file || cmd.file.size > maxResultBytes) throw "protocol";
    const bytes = new Uint8Array(await cmd.file.arrayBuffer());
    signal.throwIfAborted();
    const parsed = await readResult(bytes, source);
    const { plan, candidates, count } = parsed;
    mask = parsed.mask;
    report = {
      kind: plan.kind,
      start: plan.start,
      end: plan.end,
      count,
      focus: parsed.focus,
      imported: true,
      candidates,
      archive: bytes,
    };
  } else {
    const { analyze } = await import("./inference");
    signal.throwIfAborted();
    const result = await analyze(core, cmd, progress, signal);
    mask = result.mask;
    const { candidates } = result;
    const { count, focus } = describeMask(mask, meta.dims);
    report = { kind, start, end, count, candidates, focus, imported: false };
    if (meta.portable && crypto.subtle && meta.unit === "HU") {
      report.archive = await writeResult(
        { ...sourceGrid(meta), start, end, kind, position },
        mask,
        candidates,
      );
    }
  }
  // No study mutation until the active viewer accepts this exact result.
  signal.throwIfAborted();
  return { report, mask };
}
