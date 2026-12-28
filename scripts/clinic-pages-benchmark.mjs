// Run after compiling clinic_pb.ts into node_modules/.cache/clinic-grpc.
// Synthetic data only. Measures first response decode + trend preparation.
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { create, toBinary, fromBinary } from "@bufbuild/protobuf";
import { BodyHistorySchema as schema } from "../node_modules/.cache/clinic-grpc/clinic_pb.js";
import { trendIndex } from "../src/emr/trends/trendIndex.ts";

const patientId = "synthetic";
const panels = Array.from({ length: 50000 }, (_, i) => ({
  patientId,
  panelId: String(i),
  version: 1,
  input: {
    measuredAt: new Date(1800000000000 - i * 60000).toISOString(),
    source: "manual",
    deviceId: "fixture",
    values: [1, 2, 3, 4].map((metric, j) => ({
      metric,
      unit: ["kg", "kg/m2", "%", "kg"][j],
      decimalValue: String(10 + ((i + j) % 20)),
    })),
  },
}));
function encode(size) {
  return toBinary(
    schema,
    create(schema, {
      patientId,
      panels: panels.slice(0, size),
      page:
        size === 100
          ? { number: 1, nextToken: "next", snapshotId: "fixture" }
          : undefined,
    }),
  );
}
const full = encode(panels.length),
  first = encode(100);
function read(bytes) {
  const history = fromBinary(schema, bytes);
  return trendIndex(history.panels).series.get("1-0");
}
assert.deepEqual(read(full).slice(-100), read(first));
const samples = [[], []];
for (let i = 0; i < 7; i++) {
  for (const k of i % 2 ? [0, 1] : [1, 0]) {
    const before = performance.now();
    const rows = read(k ? first : full);
    samples[k].push(performance.now() - before);
    assert.equal(rows.length, k ? 100 : panels.length);
  }
}
const medianMs = samples.map((s) =>
  Number(s.sort((a, b) => a - b)[3].toFixed(2)),
);
console.log(
  JSON.stringify({
    panels: panels.length,
    page: 100,
    bytes: [full.length, first.length],
    medianMs,
  }),
);
