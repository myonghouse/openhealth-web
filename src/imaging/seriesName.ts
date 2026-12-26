import { tr } from "@/i18n";
import type { Series } from "./engine";

// Keep original study descriptions intact, including those matching UI labels.
export const seriesName = (series: Series) =>
  series.tags.Source === "Synthetic phantom" ? tr(series.label) : series.label;
