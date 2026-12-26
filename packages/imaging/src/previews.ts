import type { PixelSource } from "./frames.js";
import type { Series } from "./types.js";
export type Thumbnail = { width: number; height: number; bytes: Uint8Array };
type Entry = { size: number; pending: Promise<Thumbnail> };

// Keep one cache per immutable study. Account for in-flight pixels before requesting.
export class ThumbnailCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<Thumbnail>>();
  private used = 0;
  constructor(
    private readonly source: PixelSource,
    private readonly maxBytes = 4 * 1024 * 1024,
  ) {}
  clear() {
    this.entries.clear();
    this.inflight.clear();
    this.used = 0;
  }
  private remove(key: string) {
    const entry = this.entries.get(key);
    if (entry) {
      this.entries.delete(key);
      this.used -= entry.size;
    }
  }
  read(series: number, meta: Pick<Series, "dims" | "window">) {
    const [w, h, d] = meta.dims;
    if (![w, h, d].every((n) => Number.isSafeInteger(n) && n > 0))
      return Promise.reject(Error("geometry"));
    // The worker accepts only a width and derives the number of rows.
    const width = Math.max(1, Math.min(w, 128, Math.floor((128 * w) / h))),
      height = Math.max(1, Math.floor((h * width) / w));
    const command = {
      op: "review",
      mode: "off",
      series,
      index: Math.floor(d / 2),
      center: meta.window[0],
      width: meta.window[1],
      size: width,
    };
    const key = JSON.stringify([command, height]);
    const found = this.entries.get(key);
    if (found) {
      this.entries.delete(key);
      this.entries.set(key, found);
      return found.pending;
    }
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const size = width * height * 4;
    const pending = this.source
      .request(command)
      .then((bytes) => {
        if (bytes.byteLength !== size) throw Error("size");
        return { bytes, width, height };
      })
      .catch((error) => {
        if (this.entries.get(key)?.pending === pending) this.remove(key);
        throw error;
      })
      .finally(() => {
        if (this.inflight.get(key) === pending) this.inflight.delete(key);
      });
    this.inflight.set(key, pending);
    if (size <= this.maxBytes) {
      while (this.entries.size && this.used + size > this.maxBytes)
        this.remove(this.entries.keys().next().value!);
      this.entries.set(key, { size, pending });
      this.used += size;
    }
    return pending;
  }
}
