import { paintPixels } from "./rendering.js";
import type { Plane } from "./types.js";
export interface PixelSource {
  request(command: object): Promise<Uint8Array>;
}
type Command = {
  op: string;
  series: number;
  plane?: Plane;
  index?: number;
  peer?: number;
  segmented?: boolean;
  revision?: number;
  mask?: boolean;
  projection?: string;
  radius?: number;
};
type Job = {
  source: PixelSource;
  command: Command;
  key: string;
  width: number;
  height: number;
};
function compatible(a: Job, b: Job) {
  if (a.source !== b.source) return false;
  const x = a.command,
    y = b.command;
  // Never substitute a different study, slice, overlay, or review region.
  return (
    x.op === "render" &&
    y.op === "render" &&
    x.series === y.series &&
    x.plane === y.plane &&
    x.index === y.index &&
    x.peer === y.peer &&
    x.segmented === y.segmented &&
    x.revision === y.revision &&
    x.mask === y.mask &&
    x.projection === y.projection &&
    x.radius === y.radius
  );
}
export function frameReady(
  canvas: HTMLCanvasElement | null,
  key: string,
): canvas is HTMLCanvasElement {
  return (
    !!canvas &&
    canvas.width > 0 &&
    canvas.height > 0 &&
    canvas.dataset.rendered === key
  );
}
// At most one active draw and one replacement. Intermediate previews are never exportable.
export class FrameRenderer {
  private latest?: Job;
  private painted?: Job;
  private busy = false;
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly fail: (message: string) => void,
    private readonly ready?: (current: boolean) => void,
  ) {}
  render(source: PixelSource, key: string, width: number, height: number) {
    const job: Job = { source, key, width, height, command: JSON.parse(key) };
    this.latest = job;
    const c = this.canvas;
    if (!this.painted || !compatible(this.painted, job))
      c.style.visibility = "hidden";
    delete c.dataset.rendered;
    this.ready?.(false);
    if (!this.busy) void this.draw(job);
    return () => {
      if (this.latest !== job) return;
      this.latest = undefined;
      if (c.dataset.rendered === job.key) {
        delete c.dataset.rendered;
        this.ready?.(false);
      }
    };
  }
  private async draw(job: Job) {
    this.busy = true;
    const c = this.canvas;
    try {
      const bytes = await job.source.request(job.command);
      const latest = this.latest;
      if (!latest || (latest !== job && !compatible(job, latest))) return;
      paintPixels(c, bytes, job.width, job.height);
      this.painted = job;
      c.style.visibility = "visible";
      if (latest === job) {
        c.dataset.rendered = job.key;
        this.ready?.(true);
      }
    } catch (e) {
      if (this.latest === job) {
        c.width = 0;
        delete c.dataset.rendered;
        this.painted = undefined;
        this.fail(String(e));
      }
    } finally {
      this.busy = false;
      const pending = this.latest;
      if (pending && pending !== job) void this.draw(pending);
    }
  }
}
