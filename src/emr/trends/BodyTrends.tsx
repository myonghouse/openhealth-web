import { TrendChart } from "./TrendChart";
import { comparable, trendIndex, metricKey as key } from "./trendIndex";
import { memo, useMemo, useState } from "react";
import { useLocale } from "@/i18n";
import {
  BodyValue_Metric as Metric,
  BodyValue_Region as Region,
  type BodyPanel,
  type BodyValue,
} from "../clinic_pb";
import { metrics } from "../clinicRpc";
export const targetKeys = [
  "targetWeightKg",
  "weightChangeKg",
  "fatChangeKg",
  "muscleChangeKg",
] as const;
export function validTarget(i: number, value: string) {
  return (
    !value ||
    ((i === 0 ? /^\d+(\.\d+)?$/ : /^-?\d+(\.\d+)?$/).test(value) &&
      Number.isFinite(Number(value)))
  );
}
const formatter = new Intl.NumberFormat(undefined, {
  signDisplay: "always",
  maximumFractionDigits: 3,
});
export const BodyTrends = memo(function BodyTrends({
  panels,
}: {
  panels: BodyPanel[];
}) {
  const ko = useLocale() === "ko";
  const [selected, setSelected] = useState(""),
    [filter, setFilter] = useState("*"),
    [days, setDays] = useState(0);
  const { choices, series } = useMemo(() => trendIndex(panels), [panels]);
  const metric = choices.get(selected) ?? choices.values().next().value;
  if (!metric) return null;
  const label = (v: BodyValue) =>
    (ko ? metrics[v.metric] : Metric[v.metric]) +
    " " +
    (v.region
      ? ko
        ? ["", "오른팔", "왼팔", "몸통", "오른다리", "왼다리"][v.region]
        : Region[v.region]
      : "") +
    " (" +
    v.unit +
    ")";
  const all = series.get(key(metric))!;
  const devices = [...new Set(all.map((p) => p.device))];
  const device = devices.includes(filter) ? filter : "*";
  const cutoff = Date.now() - days * 86400000;
  const rows = all.filter(
    (p) => (device === "*" || device === p.device) && (!days || p.at >= cutoff),
  );
  const delta = (i: number) =>
    comparable(rows[i - 1], rows[i])
      ? formatter.format(rows[i].n - rows[i - 1].n) +
        " " +
        (metric.metric === Metric.FAT_PERCENT ? "%p" : metric.unit)
      : "—";
  return (
    <section className="grid gap-2">
      <h3>{ko ? "측정 추세" : "Trends"}</h3>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={ko ? "지표" : "Metric"}
          value={key(metric)}
          onChange={(e) => setSelected(e.target.value)}
        >
          {[...choices].map(([k, v]) => (
            <option value={k} key={k}>
              {label(v)}
            </option>
          ))}
        </select>
        <select
          aria-label={ko ? "기기" : "Device"}
          value={device}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="*">{ko ? "전체 기기" : "All devices"}</option>
          {devices.map((d) => (
            <option value={d} key={d}>
              {d || (ko ? "기기 미지정" : "Unspecified")}
            </option>
          ))}
        </select>
        <select
          aria-label={ko ? "기간" : "Period"}
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          <option value={0}>{ko ? "전체" : "All"}</option>
          {[30, 90, 365].map((n) => (
            <option key={n} value={n}>
              {n}
              {ko ? "일" : " days"}
            </option>
          ))}
        </select>
      </div>
      {!rows.length ? (
        <p>{ko ? "측정값 없음" : "No measurements"}</p>
      ) : (
        <>
          <TrendChart
            label={label(metric)}
            points={rows.map((p, i) => ({
              time: p.at,
              value: p.n,
              breakBefore: !comparable(rows[i - 1], p),
              label:
                p.date + " · " + p.panelId + " · " + p.text + " " + metric.unit,
            }))}
          />
          <div className="max-h-40 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th>{ko ? "측정 시각" : "Date"}</th>
                  <th>{ko ? "기기" : "Device"}</th>
                  <th>{metric.unit}</th>
                  <th>{ko ? "전회 대비" : "Change"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p, i) => (
                  <tr key={p.panelId}>
                    <td>
                      {p.date} · {p.panelId}
                    </td>
                    <td>{p.device}</td>
                    <td>{p.text}</td>
                    <td>{delta(i)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
});
