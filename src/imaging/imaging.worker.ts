import { processAnalysis } from "./analysisWorker";
import init, { Imaging } from "../imaging-wasm/imaging";
let job: { series: number; controller: AbortController } | undefined;
let staging = false;
const ready = init().then(() => new Imaging());
const decoder = new TextDecoder();
const empty = new Uint8Array();
self.onmessage = async ({
  data: { id, cmd, files, payload },
}: MessageEvent) => {
  try {
    const core = await ready;
    if (cmd.op === "cancel") {
      if (job?.series === cmd.series) job?.controller.abort();
      self.postMessage({ id, result: null });
      return;
    }
    if (["infer", "ai_request", "ai_import"].includes(cmd.op)) {
      if (staging || job) throw "busy";
      const controller = new AbortController();
      job = { series: cmd.series, controller };
      try {
        const result = await processAnalysis(
          core,
          cmd,
          (n) => self.postMessage({ id, progress: n }),
          controller.signal,
        );
        const transfer: Transferable[] = [];
        if ("report" in result) {
          transfer.push(result.mask.buffer as ArrayBuffer);
          if (result.report.archive)
            transfer.push(result.report.archive.buffer);
        } else transfer.push(result.archive.buffer);
        self.postMessage({ id, result }, { transfer });
      } catch (e) {
        if (controller.signal.aborted) throw "cancel";
        if (e instanceof Error && e.message === "identity") throw "identity";
        if (cmd.op !== "infer") throw "protocol";
        throw e;
      } finally {
        job = undefined;
      }
      return;
    }
    if (
      (cmd.op === "clear_segment" || cmd.op === "segment") &&
      (job || staging)
    )
      throw "busy";
    const run = (op: string, input: Uint8Array = empty) =>
      core.execute(JSON.stringify({ ...cmd, remote: undefined, op }), input);
    if (files) {
      if (staging || job) throw "busy";
      const append = cmd.op === "history_commit";
      staging = true;
      try {
        run(append ? "history_begin" : "clear");
        let i = 0;
        for (const f of files as File[]) {
          if (f.size > 128 * 1024 * 1024) throw "limit";
          if (
            cmd.remote &&
            (!cmd.remote[i] || cmd.remote.length !== files.length)
          )
            throw "identity";
          core.execute(
            JSON.stringify({
              op: append ? "history_add" : "add",
              expected: cmd.remote?.[i],
            }),
            new Uint8Array(await f.arrayBuffer()),
          );
          if (++i % 10 === 0) self.postMessage({ id, progress: i });
        }
      } catch (error) {
        if (append) run("history_cancel");
        throw error;
      } finally {
        staging = false;
      }
    }
    const result = run(cmd.op, payload);
    if (
      [
        "segment_bytes",
        "video",
        "render",
        "stl",
        "anatomy",
        "review",
        "roi3d",
        "roi_stl",
      ].includes(cmd.op)
    )
      self.postMessage({ id, result }, { transfer: [result.buffer] });
    else self.postMessage({ id, result: JSON.parse(decoder.decode(result)) });
  } catch (error) {
    self.postMessage({
      id,
      error: typeof error === "string" ? error : "engine",
    });
  }
};
