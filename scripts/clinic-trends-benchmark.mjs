// Run with Node's native TypeScript stripping. Times data projection only.
import { performance } from "node:perf_hooks";
import { strict as assert } from "node:assert";
import { trendIndex } from "../src/emr/trends/trendIndex.ts";

const panels = Array.from({ length: 5000 }, (_, i) => ({
  panelId: String(i),
  input: {
    deviceId: String(i % 3),
    source: "synthetic",
    measuredAt: new Date(
      1700000000000 + 60000 * ((i * 17) % 5000),
    ).toISOString(),
    values: Array.from({ length: 16 }, (_, j) => ({
      metric: j + 1,
      region: 0,
      decimalValue: String((i + j) % 100),
    })),
  },
  voided: i % 17 === 0,
}));
const filters = Array.from({ length: 24 }, (_, i) => ({
  metric: (i % 16) + 1,
  device: String(i % 3),
}));
function repeated() {
  return filters.map(({ metric, device }) =>
    panels
      .filter(
        (p) => !p.voided && Number.isFinite(Date.parse(p.input.measuredAt)),
      )
      .flatMap(({ panelId, input }) => {
        const v = input.values.find(
          (v) => v.metric === metric && v.region === 0,
        );
        const at = Date.parse(input.measuredAt);
        if (!v || input.deviceId !== device) return [];
        return [
          {
            panelId,
            at,
            device,
            source: input.source,
            n: Number(v.decimalValue),
            text: v.decimalValue,
            date: input.measuredAt,
          },
        ];
      })
      .sort((a, b) => a.at - b.at),
  );
}
function indexed() {
  const { series } = trendIndex(panels);
  return filters.map(({ metric, device }) =>
    series.get(metric + "-0").filter((p) => p.device === device),
  );
}
assert.deepEqual(indexed(), repeated());
const times = [[], []];
for (let pass = 0; pass < 9; pass++) {
  for (const i of pass % 2 ? [1, 0] : [0, 1]) {
    const fn = [repeated, indexed][i];
    const start = performance.now();
    const out = fn();
    times[i].push(performance.now() - start);
    assert.equal(out.length, 24);
  }
}
const [baselineMs, indexedMs] = times.map(
  (values) => values.sort((a, b) => a - b)[4],
);
console.log(
  JSON.stringify({
    panels: panels.length,
    filters: filters.length,
    baselineMs,
    indexedMs,
  }),
);
