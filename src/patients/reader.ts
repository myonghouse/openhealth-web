import { accessToken, unauthorized } from "@/auth/session";
import type { Action, Reply, Source } from "../types";

// One worker owns one WASM index. Only the current directory may use it.
export class PatientReader {
  private worker?: Worker;
  private sequence = 0;
  private page: Reply["page"];
  private detail: Reply["detail"];
  constructor(private readonly source: Source) {}

  close() {
    this.worker?.terminate();
    this.worker = undefined;
    this.page = undefined;
    this.detail = undefined;
  }

  async read(action: Action, signal: AbortSignal): Promise<Reply> {
    signal.throwIfAborted();
    if (action.type === "search") {
      this.page = undefined;
      this.detail = undefined;
    }
    if ((action.type === "more" || action.type === "scroll") && this.page) {
      this.page = { ...this.page, loadingMore: true, moreError: undefined };
    }
    const access = this.source === "api" ? accessToken() : undefined;
    const seq = ++this.sequence;
    const worker = (this.worker ??= new Worker(
      new URL("../patients.worker.ts", import.meta.url),
      { type: "module" },
    ));
    const reply = await new Promise<Reply>((resolve, reject) => {
      function cleanup() {
        worker.removeEventListener("message", receive);
        worker.removeEventListener("error", fail);
        worker.removeEventListener("messageerror", fail);
        signal.removeEventListener("abort", cancel);
      }
      function cancel() {
        cleanup();
        worker.postMessage({ cancel: seq });
        reject(signal.reason);
      }
      function fail() {
        cleanup();
        reject(new Error("engine"));
      }
      function receive({ data }: MessageEvent<Reply & { seq: number }>) {
        if (data.seq !== seq) return;
        cleanup();
        resolve(data);
      }
      worker.addEventListener("message", receive);
      worker.addEventListener("error", fail);
      worker.addEventListener("messageerror", fail);
      signal.addEventListener("abort", cancel, { once: true });
      try {
        worker.postMessage({ source: this.source, action, seq, access });
      } catch {
        fail();
      }
    }).catch(() => {
      signal.throwIfAborted();
      this.close();
      throw new Error("engine");
    });
    signal.throwIfAborted();
    if (reply.error === "unauthorized" || reply.error === "denied") {
      this.close();
      if (reply.error === "unauthorized") unauthorized(access);
      throw new Error("denied");
    }
    if (reply.page) this.page = { ...reply.page, loadingMore: false };
    else if (this.page?.loadingMore)
      this.page = { ...this.page, loadingMore: false };
    if (action.type === "select" || action.type === "page")
      this.detail = undefined;
    if (reply.detail) this.detail = reply.detail;
    if (reply.error) throw new Error(reply.error);
    return {
      page: this.page,
      detail:
        action.type === "scroll" || action.type === "more"
          ? this.detail
          : reply.detail,
    };
  }

  // During a detail read (or a missing record), retain only the directory.
  directory(action: Action) {
    return action.type === "select" ||
      action.type === "page" ||
      action.type === "more" ||
      action.type === "scroll"
      ? this.page
      : undefined;
  }

  retainedDetail(action: Action) {
    return action.type === "more" || action.type === "scroll"
      ? this.detail
      : undefined;
  }
}
