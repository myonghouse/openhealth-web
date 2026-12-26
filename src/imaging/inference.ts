// Local-only research adapters for the legacy LungMask, LiverMask and DeepOpenLung graphs.
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { huSlice, type Candidate } from "@openhealth/imaging/analysis";
import type { Imaging } from "../imaging-wasm/imaging";
import type { Series, Triple } from "./engine";
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };
type Job = {
  series: number;
  meta: Series;
  position: Triple;
  models: File[];
  start: number;
  end: number;
  kind: "lung" | "liver" | "nodule";
};
const coord = (i: number, from: number, to: number) =>
  Math.min(to - 1, Math.floor(((i + 0.5) * to) / from));
const tensor = (data: Float32Array, shape: number[]) =>
  new ort.Tensor("float32", data, shape);
function output(t: ort.Tensor, expected: number[]) {
  if (
    !t ||
    t.type !== "float32" ||
    t.dims.join() !== expected.join() ||
    !t.data.every(Number.isFinite)
  )
    throw "contract";
  return t.data as Float32Array;
}
async function session(file: File) {
  if (!file || file.size > 160 << 20) throw "model";
  return ort.InferenceSession.create(new Uint8Array(await file.arrayBuffer()), {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
}
export async function analyze(
  core: Imaging,
  job: Job,
  progress: (n: number) => void,
  signal: AbortSignal,
) {
  const { series, meta, kind, start, end, models } = job;
  const [w, h, d] = meta.dims;
  if (
    !meta.stack ||
    meta.modality !== "CT" ||
    meta.unit !== "HU" ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end >= d ||
    w * h * d > 64 << 20 ||
    meta.axes.map((a) => a[1]).join() !== "L,P,H"
  )
    throw "orientation";
  const slice = (index: number) =>
    huSlice(
      core.execute(
        JSON.stringify({ op: "hu", series, index }),
        new Uint8Array(),
      ),
      w,
      h,
    );
  const liver = kind === "liver",
    n = liver ? 512 : 256,
    count = n * n;
  const mask = new Uint8Array(w * h * d);
  const model = await session(models[0]);
  try {
    for (let z = start; z <= end; z++) {
      signal.throwIfAborted();
      const hu = slice(z),
        input = new Float32Array(count);
      // Crop padding around the body before LungMask. Keep the box for inverse mapping.
      let left = 0,
        right = w - 1,
        top = 0,
        bottom = h - 1;
      if (!liver) {
        let x0 = w,
          x1 = 0,
          y0 = h,
          y1 = 0;
        for (let i = 0; i < hu.length; i++)
          if (hu[i] > -500) {
            const x = i % w,
              y = Math.floor(i / w);
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
          }
        if (x1 > x0 && y1 > y0) {
          left = Math.max(0, x0 - 5);
          right = Math.min(w - 1, x1 + 5);
          top = Math.max(0, y0 - 5);
          bottom = Math.min(h - 1, y1 + 5);
        }
      }
      const width = right - left + 1,
        height = bottom - top + 1;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const pixel =
            hu[(top + coord(y, n, height)) * w + left + coord(x, n, width)];
          const index = liver ? (n - 1 - x) * n + n - 1 - y : y * n + x;
          input[index] = Math.max(
            0,
            Math.min(1, liver ? (pixel + 150) / 400 : (pixel + 1024) / 1624),
          );
        }
      const outputs = await model.run({
        [model.inputNames[0]]: tensor(
          input,
          liver ? [1, 1, n, n, 1] : [1, 1, n, n],
        ),
      });
      const out = output(
        outputs[model.outputNames[0]],
        liver ? [1, 1, n, n, 2] : [1, 3, n, n],
      );
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const i = coord(x, width, n),
            j = coord(y, height, n);
          const k = liver ? (n - 1 - i) * n + n - 1 - j : j * n + i;
          mask[(z * h + top + y) * w + left + x] = Number(
            liver
              ? out[k * 2 + 1] > 0.4
              : Math.max(out[k + count], out[k + 2 * count]) > out[k],
          );
        }
      progress(z - start + 1);
      // Let the worker handle cancellation between WASM runs.
      if ((z - start) % 4 === 3 || z === end)
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    await model.release();
  }
  signal.throwIfAborted();
  const candidates = kind === "nodule" ? await detect(job, slice, mask) : [];
  signal.throwIfAborted();
  return { mask, candidates };
}

async function detect(
  job: Job,
  slice: (z: number) => Float32Array,
  mask: Uint8Array,
) {
  // One 144 mm isotropic tile centered at the crosshair. This is not a whole-study scan.
  const { meta, position, models } = job;
  const [w, h, d] = meta.dims;
  const [dx, dy, dz] = meta.spacing;
  const volume = new Float32Array(144 ** 3).fill(170 / 128 - 1);
  for (let z = 0; z < 144; z++) {
    const k = Math.round(position[2] + (z - 72) / dz);
    if (k < 0 || k >= d || k < job.start || k > job.end) continue;
    const hu = slice(k);
    for (let y = 0; y < 144; y++) {
      const j = Math.round(position[1] + (y - 72) / dy);
      if (j < 0 || j >= h) continue;
      for (let x = 0; x < 144; x++) {
        const i = Math.round(position[0] + (x - 72) / dx);
        if (i < 0 || i >= w || !mask[(k * h + j) * w + i]) continue;
        volume[(z * 144 + y) * 144 + x] =
          Math.round(
            Math.min(1, Math.max(0, (hu[j * w + i] + 1200) / 1800)) * 255,
          ) /
            128 -
          1;
      }
    }
  }
  const m = 36 ** 3;
  const coords = Float32Array.from(
    { length: 3 * m },
    (_, i) =>
      ((Math.floor(i / 36 ** (2 - Math.floor(i / m))) % 36) + 0.5) / 36 - 0.5,
  );
  const detector = await session(models[1]);
  try {
    const out = output(
      (
        await detector.run({
          input_volume: tensor(volume, [1, 1, 144, 144, 144]),
          coord: tensor(coords, [1, 3, 36, 36, 36]),
        })
      ).detections,
      [1, 36, 36, 36, 3, 5],
    );
    const result: Candidate[] = [];
    for (let i = 0; i < out.length; i += 5) {
      if (out[i] < -3) continue;
      const idx = Math.floor(i / 15),
        a = [10, 30, 60][(i / 5) % 3];
      const p = [0, 1, 2].map(
        (k) =>
          position[k] +
          (1.5 +
            4 * (Math.floor(idx / 36 ** k) % 36) +
            a * out[i + 3 - k] -
            72) /
            meta.spacing[k],
      );
      const diameter = a * Math.exp(out[i + 4]);
      if (
        !Number.isFinite(diameter) ||
        diameter <= 0 ||
        diameter > 500 ||
        p.some((v, k) => v < 0 || Math.round(v) >= meta.dims[k])
      )
        continue;
      const [x, y, z] = p.map(Math.round);
      if (!mask[(z * h + y) * w + x]) continue;
      result.push({ position: [x, y, z], diameter, score: out[i] });
    }
    const kept: Candidate[] = [];
    for (const candidate of result.sort((a, b) => b.score - a.score)) {
      if (
        kept.every((other) => {
          const intersection = candidate.position.reduce(
            (v, x, k) =>
              v *
              Math.max(
                0,
                Math.min(
                  candidate.diameter,
                  other.diameter,
                  (candidate.diameter + other.diameter) / 2 -
                    Math.abs(x - other.position[k]) * meta.spacing[k],
                ),
              ),
            1,
          );
          return (
            intersection /
              (candidate.diameter ** 3 + other.diameter ** 3 - intersection) <
            0.05
          );
        })
      )
        kept.push(candidate);
      if (kept.length === 20) break;
    }
    return kept;
  } finally {
    await detector.release();
  }
}
