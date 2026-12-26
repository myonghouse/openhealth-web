import { RangeControl } from "@/imaging/RangeControl";
import { tr } from "@/i18n";
import { SlidersHorizontal } from "lucide-react";
import type { Options, Series, Triple } from "../engine";
import { modalityName } from "./SeriesRail";

export function ColorSettings({
  meta,
  opts,
  patch,
}: {
  meta: Series;
  opts: Options;
  patch: (next: Partial<Options>) => void;
}) {
  const levels = opts.color_adjust ?? [0, 1, 1];
  return (
    <section className="iv-modality">
      <h2>
        <SlidersHorizontal />
        {modalityName(meta)} {tr("· 색상")}
        <em>{meta.tags.PhotometricInterpretation}</em>
      </h2>
      {[tr("밝기"), tr("대비"), tr("채도")].map((name, i) => (
        <RangeControl
          key={i}
          label={name}
          output={i ? Math.round(levels[i] * 100) + "%" : levels[i]}
          min={i ? 0 : -128}
          max={i ? 2 : 128}
          step={i ? 0.05 : 1}
          value={levels[i]}
          onValueChange={(v) => {
            const next: Triple = [...levels];
            next[i] = v;
            patch({ color_adjust: next });
          }}
        />
      ))}
      <div className="iv-actions">
        <button
          onClick={() => patch({ color_adjust: [levels[0], levels[1], 0] })}
        >
          {tr("흑백 보기")}
        </button>
        <button
          onClick={() => patch({ color_adjust: undefined, invert: false })}
        >
          {tr("원본 색상")}
        </button>
      </div>
      <p>
        {tr(
          "색상 조절은 화면과 PNG에 적용됩니다. 수치와 병변 검토는 원본 기준입니다.",
        )}
      </p>
    </section>
  );
}
