// Identical synthetic input and commands on both builds. Includes JS-WASM copies.
import { readFile } from "node:fs/promises";
import init, { Imaging } from "../src/imaging-wasm/imaging.js";
const binary =
  process.argv[2] ??
  new URL("../src/imaging-wasm/imaging_bg.wasm", import.meta.url);
await init({ module_or_path: await readFile(binary) });
const session = new Imaging(),
  empty = new Uint8Array();
session.execute('{"op":"demo"}', empty);
const region = {
  shape: "ellipse",
  points: [
    [32, 32],
    [169, 148],
  ],
  first: 40,
  last: 119,
};
const base = { plane: "axial", center: -500, width: 1600, index: 80 };
function suite(cases) {
  for (const [name, cmd, n] of cases) {
    measure(name, cmd, n);
  }
}
suite([
  ["source", { ...base, op: "render" }, 150],
  [
    "circle",
    {
      ...base,
      op: "measure",
      mode: "circle",
      points: [
        [100, 82],
        [104, 86],
      ],
    },
    300,
  ],
  ["review", { ...base, op: "review", mode: "off", region }, 100],
  [
    "thumbnail",
    { ...base, op: "review", mode: "signal", opacity: 0.6, size: 96, region },
    100,
  ],
  ["profile", { op: "profile", region, threshold: -100, upper: 200 }, 15],
  [
    "MIP",
    { ...base, op: "render", plane: "mip", size: 184, yaw: 32, pitch: 8 },
    12,
  ],
]);
if (!process.argv[2] || process.env.BENCH_MODALITIES === "1") {
  session.execute('{"op":"modalities"}', empty);
  suite([
    [
      "PET_CT",
      { ...base, op: "render", peer: 1, blend: 0.7, floor: 0, ceiling: 8 },
      60,
    ],
    [
      "MRA_21",
      {
        ...base,
        op: "render",
        index: 40,
        series: 3,
        radius: 10,
        projection: "max",
        center: 450,
        width: 900,
      },
      30,
    ],
    [
      "DX",
      {
        ...base,
        op: "render",
        series: 2,
        index: 0,
        center: 0.5,
        width: 1,
        sharpen: 1,
      },
      100,
    ],
  ]);
}
function measure(name, cmd, n) {
  const command = JSON.stringify(cmd);
  const times = [];
  let checksum = 0;
  for (let i = -3; i < n; i++) {
    const start = performance.now();
    const bytes = session.execute(command, empty);
    if (i >= 0) times.push(performance.now() - start);
    if (i === 0)
      for (const byte of bytes)
        checksum = (Math.imul(checksum, 31) + byte) >>> 0;
  }
  times.sort((a, b) => a - b);
  console.log(
    name,
    "median/p95 ms",
    times[Math.floor(n * 0.5)].toFixed(4),
    times[Math.floor(n * 0.95)].toFixed(4),
    "checksum",
    checksum,
  );
}
session.free();
