import type { BodyPanel, BodyValue } from "../clinic_pb";
export const metricKey = (v: BodyValue) => v.metric + "-" + v.region;
export type TrendRow = {
  panelId: string;
  at: number;
  device: string;
  source: string;
  n: number;
  text: string;
  date: string;
};
export function trendIndex(panels: readonly BodyPanel[]) {
  const choices = new Map<string, BodyValue>();
  const series = new Map<string, TrendRow[]>();
  const dated = panels
    .flatMap((p) => {
      if (!p.input || p.voided) return [];
      const at = Date.parse(p.input.measuredAt);
      return Number.isFinite(at)
        ? [{ panelId: p.panelId, input: p.input, at }]
        : [];
    })
    .sort(
      (a, b) =>
        a.at - b.at ||
        (a.panelId < b.panelId ? -1 : a.panelId > b.panelId ? 1 : 0),
    );
  for (const { panelId, input, at } of dated)
    for (const v of input.values) {
      const k = metricKey(v);
      choices.set(k, v);
      let rows = series.get(k);
      if (!rows) {
        rows = [];
        series.set(k, rows);
      }
      rows.push({
        panelId,
        at,
        device: input.deviceId,
        source: input.source,
        n: Number(v.decimalValue),
        text: v.decimalValue,
        date: input.measuredAt,
      });
    }
  return { choices, series };
}
export function comparable(a: TrendRow | undefined, b: TrendRow) {
  return !!a && a.device === b.device && a.source === b.source && a.at < b.at;
}
