import { readFile } from "node:fs/promises";
import init, { Imaging } from "../src/imaging-wasm/imaging.js";
await init({
  module_or_path: await readFile(
    new URL("../src/imaging-wasm/imaging_bg.wasm", import.meta.url),
  ),
});
const session = new Imaging(),
  empty = new Uint8Array();
session.execute('{"op":"demo"}', empty);
for (const [plane, size, n] of [
  ["axial", 0, 100],
  ["volume", 184, 15],
  ["volume", 512, 7],
  ["mesh", 512, 12],
]) {
  const times = [];
  for (let i = 0; i <= n; i++) {
    const cmd = JSON.stringify({
      op: "render",
      plane,
      index: 50 + (i % 40),
      center: -500,
      width: 1600,
      threshold: 250,
      upper: 3071,
      size,
      yaw: -28 + 2 * i,
      pitch: 13,
      opacity: 0.94,
    });
    const t = performance.now();
    const rgba = session.execute(cmd, empty);
    times.push(performance.now() - t);
    if (rgba.length !== 4 * (size ? size ** 2 : 224 * 176))
      throw Error("Unexpected dimensions");
  }
  const first = times.shift();
  times.sort((a, b) => a - b);
  console.log(
    plane,
    size || "224x176",
    "first ms",
    first.toFixed(2),
    "warm median ms",
    times[Math.floor(n / 2)].toFixed(2),
  );
}
session.free();
