import { Button } from "@/components/ui/button";
import { TrendChart } from "./TrendChart";
import { memo, useMemo } from "react";
import {
  ArrowUpRight,
  Heart,
  Scale,
  Thermometer,
  Activity,
} from "lucide-react";
import type { ClinicalItem } from "../clinical";
import { useLocale } from "@/i18n";

function quantity(item: ClinicalItem) {
  const q = item.raw.valueQuantity as Record<string, unknown> | undefined;
  if (
    !q ||
    q.comparator ||
    typeof q.value !== "number" ||
    !Number.isFinite(q.value) ||
    item.raw.component
  )
    return;
  const unit = q.unit || q.code;
  if (typeof unit !== "string" || !unit.trim()) return;
  const code = item.raw.code as
    { coding?: { system?: string; code?: string }[] } | undefined;
  const first = Array.isArray(code?.coding) ? code.coding[0] : undefined;
  const time = Date.parse(item.date);
  return {
    item,
    value: q.value,
    unit,
    time,
    key: JSON.stringify([
      item.title,
      first?.system,
      first?.code,
      q.system,
      q.code,
      unit,
    ]),
  };
}

function historyFor(item: ClinicalItem, results: ClinicalItem[]) {
  const q = quantity(item);
  const points = [];
  if (q && Number.isFinite(q.time)) {
    for (const candidate of results) {
      if (candidate.title !== item.title) continue;
      const point = quantity(candidate);
      if (point?.key !== q.key || !Number.isFinite(point.time)) continue;
      points.push(point);
      if (points.length === 24) break;
    }
  }
  return points;
}

export function ReadingHistory({
  record,
  results,
  open,
}: {
  record: ClinicalItem;
  results: ClinicalItem[];
  open: (entry: ClinicalItem) => void;
}) {
  const lang = useLocale();
  const history = useMemo(() => historyFor(record, results), [record, results]);
  if (
    history.length < 2 ||
    !history.some((point) => point.item.id === record.id)
  )
    return null;
  return (
    <details className="emr-history">
      <summary>
        {lang === "ko" ? "최근 측정 기록" : "Recent readings"} ({history.length}
        )
      </summary>
      <div>
        {history.map(({ item }) => (
          <Button
            variant="ghost"
            data-native-control
            key={item.id}
            aria-pressed={item.id === record.id}
            onClick={() => open(item)}
          >
            <time>{item.date}</time>
            <b>{item.value}</b>
          </Button>
        ))}
      </div>
    </details>
  );
}

// Input is newest first. Never infer missing readings or connect different units.
function series(results: ClinicalItem[]) {
  const seen = new Set<string>();
  const cards = [];
  for (const item of results) {
    if (seen.has(item.title)) continue;
    seen.add(item.title);
    const q = quantity(item);
    const points = historyFor(item, results);
    cards.push({ item, q, points: points.reverse() });
    if (cards.length === 3) break;
  }
  return cards;
}

export const TrendCards = memo(function TrendCards({
  results,
  open,
}: {
  results: ClinicalItem[];
  open: (item: ClinicalItem) => void;
}) {
  const cards = useMemo(() => series(results), [results]);
  const lang = useLocale();
  if (!cards.length) return null;
  return (
    <div className="emr-metrics">
      {cards.map(({ item, q, points }) => {
        const [Icon, tone] =
          q?.unit === "kg"
            ? ([Scale, "weight"] as const)
            : ["°C", "Cel", "°F"].includes(q?.unit ?? "")
              ? ([Thermometer, "temperature"] as const)
              : /^(맥박|심박수|heart rate|pulse)$/i.test(item.title)
                ? ([Heart, "pulse"] as const)
                : ([Activity, "reading"] as const);
        const trend =
          points.length > 1 && points.at(-1)?.time !== points[0].time;
        return (
          <Button
            variant="ghost"
            data-native-control
            key={item.id}
            className={tone}
            onClick={() => open(item)}
          >
            <span>
              <Icon />
              {item.title}
              <ArrowUpRight />
            </span>
            <strong>
              {q ? (
                <>
                  {q.value} <em>{q.unit}</em>
                </>
              ) : (
                item.value
              )}
            </strong>
            {trend && <TrendChart compact points={points} />}
            <small>
              {item.date.slice(0, 10)}
              {trend && (
                <span>
                  {lang === "ko"
                    ? points.length + "회"
                    : points.length + " readings"}
                </span>
              )}
            </small>
          </Button>
        );
      })}
    </div>
  );
});
