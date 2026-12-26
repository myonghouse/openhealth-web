import { tr } from "@/i18n";
import { seriesName } from "../seriesName";
import type { Catalog } from "@openhealth/imaging/dicom";

export function SeriesSelect({
  catalog,
  series,
  select,
}: {
  catalog: Catalog;
  series: number;
  select: (id: number) => void;
}) {
  return (
    <select
      aria-label={tr("시리즈")}
      value={series}
      onChange={(e) => select(Number(e.currentTarget.value))}
    >
      {catalog.series.map((s, i) => (
        <option key={i} value={i}>
          {i + 1}. {s.date} {seriesName(s)}
          {!s.video ? " · " + s.dims[2] + tr("장") : ""}
        </option>
      ))}
    </select>
  );
}
