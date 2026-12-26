import { describeMask } from "./mask.js";
export { describeMask };
import type { Series, Triple } from "./types.js";
import {
  maxRequestBytes,
  maxResultBytes,
  packet,
  requestLimit,
  requireValid,
  unpack,
  volumeLimit,
} from "./packet.js";
export { maxRequestBytes, maxResultBytes, requestLimit, volumeLimit };
export const protocol = "openhealth.dicom.ai/1";
export const tasks = ["lung", "liver", "nodule"] as const;
export type Task = (typeof tasks)[number];
export type Candidate = { position: Triple; diameter: number; score: number };
export type Grid = { reference: string; dims: Triple; spacing: Triple };
export type Plan = Grid & {
  kind: Task;
  start: number;
  end: number;
  position: Triple;
};
type Source = Pick<
  Series,
  | "modality"
  | "unit"
  | "stack"
  | "portable"
  | "axes"
  | "reference"
  | "dims"
  | "spacing"
>;
const validTriple = (value: unknown): value is Triple =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
function grid(g: Grid): Grid {
  requireValid(
    typeof g.reference === "string" &&
      /^[0-9a-f]{64}$/.test(g.reference) &&
      validTriple(g.dims) &&
      g.dims.every((n) => Number.isSafeInteger(n) && n > 0) &&
      validTriple(g.spacing) &&
      g.spacing.every((n) => n > 0) &&
      g.dims[0] * g.dims[1] * g.dims[2] <= volumeLimit,
  );
  return { reference: g.reference, dims: [...g.dims], spacing: [...g.spacing] };
}
export function sourceGrid(meta: Source) {
  requireValid(
    meta.stack &&
      meta.portable &&
      meta.modality === "CT" &&
      meta.unit === "HU" &&
      meta.axes.map((a) => a[1]).join(",") === "L,P,H",
  );
  return grid(meta);
}
const inside = (p: Triple, dims: Triple) =>
  validTriple(p) &&
  p.every((n, i) => Number.isInteger(n) && n >= 0 && n < dims[i]);
function planOf(g: Plan): Plan {
  const source = grid(g);
  const { kind, start, end, position } = g;
  requireValid(
    tasks.includes(kind) &&
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      start <= end &&
      end < source.dims[2] &&
      inside(position, source.dims),
  );
  return { ...source, kind, start, end, position: [...position] };
}
function readPlan(header: Record<string, unknown>, type: "request" | "result") {
  requireValid(header.protocol === protocol && header.type === type);
  const plan = planOf(header as Plan);
  const fields = ["protocol", "type", ...Object.keys(plan)];
  if (type === "result") fields.push("candidates");
  requireValid(
    Object.keys(header).length === fields.length &&
      fields.every((key) => Object.hasOwn(header, key)),
  );
  return plan;
}
function length(p: Plan) {
  return p.dims[0] * p.dims[1] * (p.end - p.start + 1);
}
const base = (p: Plan) => p.start * p.dims[0] * p.dims[1];

export function writeRequest(
  input: Plan,
  slice: (index: number) => Uint8Array,
  options: { signal?: AbortSignal; progress?: (done: number) => void } = {},
) {
  const p = planOf(input),
    stride = p.dims[0] * p.dims[1] * 4;
  requireValid(length(p) <= requestLimit);
  const { signal, progress } = options;
  signal?.throwIfAborted();
  return packet(
    { protocol, type: "request", ...p },
    length(p) * 4,
    async (bytes) => {
      let last = performance.now();
      for (let z = p.start; z <= p.end; z++) {
        signal?.throwIfAborted();
        const row = slice(z);
        requireValid(row.length === stride);
        checkFloats(row);
        bytes.set(row, (z - p.start) * stride);
        if (z === p.end || performance.now() - last >= 16) {
          progress?.(z - p.start + 1);
          if (signal)
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
          last = performance.now();
        }
      }
      signal?.throwIfAborted();
    },
  );
}
function checkFloats(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < bytes.length; i += 4)
    requireValid(Number.isFinite(v.getFloat32(i, true)));
}
export async function readRequest(bytes: Uint8Array) {
  const { header, payload } = await unpack(bytes, maxRequestBytes);
  const plan = readPlan(header, "request");
  requireValid(
    length(plan) <= requestLimit && payload.length === length(plan) * 4,
  );
  checkFloats(payload);
  return {
    plan,
    hu: new DataView(payload.buffer, payload.byteOffset, payload.byteLength),
  };
}
function checkedCandidates(input: Candidate[], plan: Plan, mask: Uint8Array) {
  requireValid(
    Array.isArray(input) &&
      input.length <= 20 &&
      (plan.kind === "nodule" || !input.length),
  );
  const [w, h] = plan.dims;
  return input.map((c) => {
    requireValid(
      c &&
        Object.keys(c).length === 3 &&
        inside(c.position, plan.dims) &&
        Number.isFinite(c.diameter) &&
        c.diameter > 0 &&
        c.diameter <= 500 &&
        Number.isFinite(c.score),
    );
    const [x, y, z] = c.position;
    requireValid(
      z >= plan.start && z <= plan.end && mask[(z * h + y) * w + x] === 1,
    );
    return {
      position: [x, y, z] as Triple,
      diameter: c.diameter,
      score: c.score,
    };
  });
}
export function writeResult(
  input: Plan,
  mask: Uint8Array,
  candidates: Candidate[] = [],
) {
  const p = planOf(input),
    [w, h, d] = p.dims,
    offset = base(p),
    count = length(p);
  requireValid(mask.length === w * h * d);
  const hits = checkedCandidates(candidates, p, mask);
  return packet(
    { protocol, type: "result", ...p, candidates: hits },
    Math.ceil(count / 8),
    (bytes) => {
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const k = i - offset;
        requireValid(mask[i] === 1 && k >= 0 && k < count);
        bytes[k >>> 3] |= 1 << (k & 7);
      }
    },
  );
}
export async function readResult(bytes: Uint8Array, expected: Grid) {
  const target = grid(expected);
  const { header, payload } = await unpack(bytes, maxResultBytes);
  const plan = readPlan(header, "result"),
    [w, h, d] = plan.dims,
    n = length(plan);
  if (
    plan.reference !== target.reference ||
    plan.dims.some(
      (v, i) => v !== target.dims[i] || plan.spacing[i] !== target.spacing[i],
    )
  )
    throw Error("identity");
  requireValid(
    payload.length === Math.ceil(n / 8) &&
      (!(n % 8) || payload.at(-1)! >>> (n % 8) === 0),
  );
  const mask = new Uint8Array(w * h * d),
    offset = base(plan);
  for (let i = 0; i < n; i++)
    mask[offset + i] = (payload[i >>> 3] >>> (i & 7)) & 1;
  return {
    plan,
    mask,
    ...describeMask(mask, plan.dims),
    candidates: checkedCandidates(header.candidates as Candidate[], plan, mask),
  };
}

// The Rust engine returns little-endian HU bytes, potentially a subview of a larger buffer.
const nativeLE = new Uint8Array(Uint16Array.of(1).buffer)[0] === 1;
export function huSlice(raw: Uint8Array, width: number, height: number) {
  requireValid(
    Number.isSafeInteger(width) &&
      Number.isSafeInteger(height) &&
      width > 0 &&
      height > 0 &&
      raw.byteLength === width * height * 4,
  );
  if (!nativeLE) {
    const data = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    return Float32Array.from({ length: width * height }, (_, i) =>
      data.getFloat32(i * 4, true),
    );
  }
  const aligned = raw.byteOffset % 4 ? new Uint8Array(raw) : raw;
  return new Float32Array(aligned.buffer, aligned.byteOffset, width * height);
}
