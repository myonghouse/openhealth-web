import { line } from "d3-shape";
import { memo, useMemo } from "react";

type Point = {
  time: number;
  value: number;
  label?: string;
  breakBefore?: boolean;
};
type Props = { points: readonly Point[]; label?: string; compact?: boolean };

// Use real elapsed time, with no interpolation across incompatible observations.
// A single SVG path replaces a separate line element per adjacent pair.
export const TrendChart = memo(function TrendChart({
  points,
  label,
  compact,
}: Props) {
  const plot = useMemo(() => {
    if (!points.length) return;
    let low = Infinity,
      high = -Infinity;
    for (const p of points) {
      if (!Number.isFinite(p.value) || !Number.isFinite(p.time)) return;
      low = Math.min(low, p.value);
      high = Math.max(high, p.value);
    }
    const start = points[0].time,
      span = points[points.length - 1].time - start;
    if (!Number.isFinite(high - low)) return;
    const marks = points.map((p, i) => ({
      x: span ? 12 + 456 * ((p.time - start) / span) : 240,
      y: high === low ? 60 : 108 - 96 * ((p.value - low) / (high - low)),
      label: p.label,
      split: i > 0 && (p.breakBefore || p.time <= points[i - 1].time),
    }));
    type Mark = (typeof marks)[number];
    const path = line<Mark | null>()
      .defined((p) => p !== null)
      .x((p) => p!.x)
      .y((p) => p!.y)(marks.flatMap((m) => (m.split ? [null, m] : [m])));
    return { path, marks };
  }, [points]);
  if (!plot) return null;
  return (
    <svg
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={!label}
      viewBox="0 0 480 120"
      className={compact ? "emr-trend" : "w-full max-h-44 text-primary"}
      preserveAspectRatio={compact ? "none" : undefined}
    >
      <path
        d={plot.path ?? undefined}
        stroke="currentColor"
        strokeWidth={compact ? 2 : 1.5}
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
      {(compact ? plot.marks.slice(-1) : plot.marks).map((m, i) => (
        <circle
          key={i}
          cx={m.x}
          cy={m.y}
          fill="currentColor"
          r={compact ? 7 : 3}
        >
          {m.label && <title>{m.label}</title>}
        </circle>
      ))}
    </svg>
  );
});
