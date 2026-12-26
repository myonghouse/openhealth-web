import { readFile } from "node:fs/promises";
import init, { PatientIndex } from "../src/wasm/health.js";
await init({
  module_or_path: await readFile(
    new URL("../src/wasm/health_bg.wasm", import.meta.url),
  ),
});
const count = 10000;
const bytes = new TextEncoder().encode(
  JSON.stringify({
    resourceType: "Bundle",
    type: "searchset",
    total: count,
    entry: Array.from({ length: count }, (_, i) => ({
      resource: {
        resourceType: "Patient",
        id: "demo-" + i,
        name: [{ text: "가상환자 " + (count - i) }],
        identifier: [{ system: "urn:test", value: "A" + i }],
      },
    })),
  }),
);
const index = new PatientIndex();
const empty = new Uint8Array();
function run(command, input = empty) {
  const result = JSON.parse(index.execute(JSON.stringify(command), input));
  if (result.error) throw Error(result.error);
  return result.data;
}
const start = performance.now();
if (run({ op: "load" }, bytes).loaded !== count)
  throw Error("unexpected row count");
const loadMs = performance.now() - start;
const times = [];
for (let i = 0; i < 1050; i++) {
  const t = performance.now();
  const page = run({
    op: "page",
    offset: (i * 7) % (count - 7),
    limit: 7,
    field: "name",
    query: "",
    descending: false,
  });
  if (page.rows.length !== 7) throw Error("missing rows");
  if (i >= 50) times.push(performance.now() - t);
}
times.sort((a, b) => a - b);
console.log({
  count,
  bytes: bytes.length,
  loadMs,
  medianPageMs: times[500],
  p95PageMs: times[950],
});
index.free();
