// Run each build in a fresh process. WebAssembly memory only grows.
import { readFile } from "node:fs/promises";
import init, { Imaging } from "../src/imaging-wasm/imaging.js";
const path =
  process.argv[2] ??
  new URL("../src/imaging-wasm/imaging_bg.wasm", import.meta.url);
const wasm = await init({ module_or_path: await readFile(path) });
const bytes = await readFile(
  new URL(
    "../imaging/public/atlas/z-anatomy-musculoskeletal.glb",
    import.meta.url,
  ),
);
const session = new Imaging();
const samples = [];
for (let i = 0; i < 4; i++) {
  const t = performance.now();
  const result = session.execute('{"op":"anatomy"}', bytes);
  samples.push(performance.now() - t);
  if (i !== 0) continue;
  const length = new DataView(result.buffer, result.byteOffset).getUint32(
    0,
    true,
  );
  const { parts, vertices } = JSON.parse(
    new TextDecoder().decode(result.subarray(4, 4 + length)),
  );
  const begin = ((length + 7) & ~3) + result.byteOffset;
  const data = new DataView(result.buffer, begin, vertices);
  const indices = new Uint32Array(result.buffer, begin + vertices);
  const nodes = new Set(parts.map((p) => p.node));
  let high = -Infinity,
    low = Infinity;
  for (let k = 4; k < vertices; k += 20) {
    const y = data.getFloat32(k, true);
    low = Math.min(y, low);
    high = Math.max(y, high);
  }
  let forward = 0,
    inverted = 0,
    ambiguous = 0;
  // Sample a triangle every 31 faces. Compare geometric and averaged source normals.
  for (let k = 0; k < indices.length; k += 93) {
    const [a, b, c] = [
      indices[k] * 20,
      indices[k + 1] * 20,
      indices[k + 2] * 20,
    ];
    const xyz = [0, 4, 8];
    const delta = (j) =>
      xyz.map(
        (i) => data.getFloat32(j + i, true) - data.getFloat32(a + i, true),
      );
    const [x, y, z] = delta(b),
      [u, v, w] = delta(c);
    const d = [y * w - z * v, z * u - x * w, x * v - y * u].reduce(
      (sum, f, i) =>
        sum +
        f *
          (data.getInt8(a + 12 + i) +
            data.getInt8(b + 12 + i) +
            data.getInt8(c + 12 + i)),
      0,
    );
    if (Math.abs(d) < 1e-11) ambiguous++;
    else if (d < 0) inverted++;
    else forward++;
  }
  console.log(
    JSON.stringify({
      nodes: nodes.size,
      parts: parts.length,
      vertices: vertices / 20,
      triangles: indices.length / 3,
      low,
      high,
      forward,
      inverted,
      ambiguous,
      wasmMiB: wasm.memory.buffer.byteLength / 1048576,
    }),
  );
  console.log(
    parts
      .filter((p) => /femur|biceps brachii/i.test(p.name))
      .slice(0, 8)
      .map((p) =>
        [
          p.name,
          p.node,
          p.layer,
          p.center[0].toFixed(2),
          p.size.toFixed(3),
        ].join(" "),
      )
      .join("\n"),
  );
}
console.log(
  "first/warm ms",
  samples[0].toFixed(2),
  samples
    .slice(1)
    .sort((a, b) => a - b)[1]
    .toFixed(2),
);
session.free();
