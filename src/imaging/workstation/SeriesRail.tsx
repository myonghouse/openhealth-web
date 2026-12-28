import { Button } from "@/components/ui/button";
import { paintPixels } from "@openhealth/imaging/dicom";
import { seriesName } from "@/imaging/seriesName";
import { tr, useLocale } from "@/i18n";
import { memo, useEffect, useRef } from "react";
import { Film, Layers } from "lucide-react";
import type { Catalog, Engine, Series } from "../engine";

export const modalityName = (s: Series) =>
  s.scout
    ? "Localizer"
    : s.radiograph
      ? "X-ray"
      : s.tags.AngioFlag === "Y"
        ? "MRA"
        : (
            {
              ES: tr("내시경"),
              US: tr("초음파"),
              MR: "MRI",
              PT: "PET",
              CT: "CT",
              XC: tr("외부 카메라"),
            } as Record<string, string>
          )[s.modality] || s.modality;

const Preview = memo(function Preview({
  engine,
  series,
  meta,
}: {
  engine: Engine;
  series: number;
  meta: Series;
}) {
  useLocale();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let alive = true;
    c.hidden = false;
    const observer = new IntersectionObserver((events) => {
      if (!alive || !events.at(-1)?.isIntersecting) return;
      observer.disconnect();
      engine.previews
        .read(series, meta)
        .then(({ bytes, width, height }) => {
          if (!alive) return;
          paintPixels(c, bytes, width, height);
        })
        .catch(() => {
          if (alive) c.hidden = true;
        });
    });
    observer.observe(c);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [engine, meta, series]);
  const ratio =
    (meta.dims[0] * meta.spacing[0]) / (meta.dims[1] * meta.spacing[1]);
  return meta.video ? (
    <Film />
  ) : (
    <canvas
      ref={ref}
      aria-hidden="true"
      style={{
        aspectRatio: ratio,
        width: "min(100cqw, " + 100 * ratio + "cqh)",
      }}
    />
  );
});
export const SeriesRail = memo(function SeriesRail({
  catalog,
  engine,
  series,
  select,
}: {
  catalog: Catalog;
  engine: Engine;
  series: number;
  select: (i: number) => void;
}) {
  useLocale();
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const item = selected.current;
    if (item && item.offsetParent)
      item.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [series]);
  if (catalog.series.length < 2) return null;
  return (
    <div className="ws-rail" role="navigation" aria-label={tr("검사 탐색")}>
      <h2>
        <Layers />
        {tr("검사 목록")} <em>{catalog.series.length}</em>
      </h2>
      {catalog.series.map((s, i) => (
        <Button variant="ghost" data-native-control
          key={i}
          ref={series === i ? selected : undefined}
          title={seriesName(s)}
          aria-label={tr("검사 ") + (i + 1) + " " + modalityName(s)}
          aria-current={series === i}
          onClick={() => select(i)}
        >
          <div>
            <Preview {...{ engine, series: i, meta: s }} />
          </div>
          <strong>
            {modalityName(s)}
            <small>
              {s.dims[2]} {s.cine ? "F" : tr("장")}
            </small>
          </strong>
          <span>{s.date || seriesName(s)}</span>
        </Button>
      ))}
    </div>
  );
});
