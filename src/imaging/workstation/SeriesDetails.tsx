import { SeriesSelect } from "./SeriesSelect";

import { tr } from "@/i18n";
import { Layers } from "lucide-react";
import type { Catalog, Series } from "../engine";
export function SeriesDetails({
  meta,
  catalog,
  series,
  select,
}: {
  meta: Series;
  catalog: Catalog;
  series: number;
  select: (id: number) => void;
}) {
  return (
    <section>
      <h2>
        <Layers /> {tr("시리즈")}{" "}
        <em>
          {series + 1} / {catalog.series.length}
        </em>
      </h2>
      <SeriesSelect {...{ catalog, series, select }} />
      <p>
        {meta.dims.join(" × ")}{" "}
        {meta.calibrated
          ? " • " +
            meta.spacing
              .slice(0, meta.stack ? 3 : 2)
              .map((n) => +n.toFixed(3))
              .join(" × ") +
            " mm"
          : " • px"}
      </p>
      {!meta.stack && (
        <p>
          {meta.cine
            ? tr("시간 순서 프레임 · 공간 재구성 제외") +
              (meta.fps ? " · " + meta.fps.toFixed(1) + " fps" : "")
            : tr(
                "원본 프레임만 표시합니다. 공간 정보가 있는 연속 단면에서 3D를 사용할 수 있습니다.",
              )}
        </p>
      )}
      {!!catalog.skipped && (
        <p>
          {tr("읽지 못한 파일")} {catalog.skipped}
          {tr("개")}
        </p>
      )}
      <details>
        <summary>{tr("DICOM 태그")}</summary>
        {Object.entries(meta.tags).map(([k, v]) => (
          <p key={k}>
            {k} · {v}
          </p>
        ))}
      </details>
    </section>
  );
}
