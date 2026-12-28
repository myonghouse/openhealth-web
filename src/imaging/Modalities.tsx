import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { RangeControl } from "@/imaging/RangeControl";
import { seriesName } from "@/imaging/seriesName";
import { tr } from "@/i18n";
import { ColorSettings } from "./workstation/ColorSettings";
import { useRef, useState } from "react";
import { Layers, ScanLine } from "lucide-react";
import type { Engine, Series, Options, Catalog } from "./engine";

type Props = {
  engine: Engine;
  catalog: Catalog;
  meta: Series;
  opts: Options;
  index: number;
  patch: (changes: Partial<Options>) => void;
  changeLayout: (layout: string) => void;
  fail: (error: string) => void;
};

export function Modalities({
  engine,
  catalog,
  meta,
  opts,
  index,
  patch,
  changeLayout,
  fail,
}: Props) {
  const [busy, setBusy] = useState(false);
  const latest = useRef(index);
  latest.current = index;
  const { modality, tags } = meta;
  const mr = modality === "MR",
    ct = modality === "CT",
    pet = modality === "PT";
  const peer = opts.peer == null ? undefined : catalog.series[opts.peer];
  async function auto() {
    setBusy(true);
    try {
      const result = await engine.request<{ center: number; width: number }>({
        op: "auto_window",
        series: opts.series,
        index,
      });
      if (latest.current === index)
        patch({ ...result, voi: meta.hasLut ? "LINEAR_EXACT" : opts.voi });
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  function pair(id: number) {
    if (id < 0) {
      patch({ peer: undefined });
      return;
    }
    const [center, width] = catalog.series[id].window;
    changeLayout("2D");
    patch({
      peer: id,
      blend: 0.7,
      floor: 0,
      ceiling: Math.max(0.001, center + width / 2),
      radius: 0,
      segmented: false,
      mask: false,
    });
  }
  function slab(mode: string) {
    changeLayout("2D");
    patch({
      projection: mode,
      radius: mode ? Math.min(5, meta.dims[2] - 1) : 0,
      peer: undefined,
      segmented: false,
      mask: false,
    });
  }
  if (meta.color) return <ColorSettings {...{ meta, opts, patch }} />;
  return (
    <section className="iv-modality">
      <h2>
        <ScanLine />
        {meta.radiograph
          ? "X-ray"
          : pet
            ? "PET"
            : mr
              ? "MR · MRA"
              : ct
                ? tr("CT · PET 융합")
                : modality}
        <em>{meta.unit}</em>
      </h2>
      {meta.radiograph && (
        <>
          <p>
            {[
              tags.ViewPosition,
              tags.ImageLaterality || tags.Laterality,
              tags.PhotometricInterpretation,
              tags.PresentationIntentType,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>
            {meta.calibrated
              ? tr("DICOM 보정 간격 적용 · 보정면 확인 필요")
              : tr("환자 기준 확대 보정 미확인 · 거리 단위 px")}
          </p>
          <RangeControl
            label={tr("윤곽 강조")}
            min={0}
            max={2}
            step={0.1}
            value={opts.sharpen ?? 0}
            onValueChange={(sharpen) => patch({ sharpen, mask: false })}
          />
        </>
      )}
      <div className="iv-actions">
        <Button variant="ghost" data-native-control onClick={auto} disabled={busy}>
          {tr("자동 창 1–99%")}
        </Button>
        <Button variant="ghost" data-native-control
          onClick={() =>
            patch({
              center: meta.window[0],
              width: meta.window[1],
              sharpen: 0,
              hot: false,
              voi: undefined,
            })
          }
        >
          {tr("기본 창")}
        </Button>
      </div>
      {(meta.radiograph || pet || mr || meta.hasLut) && (
        <select
          aria-label={tr("표시 곡선")}
          value={opts.voi ?? ""}
          onChange={(e) => {
            const voi = e.target.value || undefined;
            const linear =
              (voi ||
                tags.VOILUTFunction ||
                (pet ? "LINEAR_EXACT" : "LINEAR")) === "LINEAR";
            patch({
              voi,
              width: linear ? Math.max(1, opts.width) : opts.width,
            });
          }}
        >
          <option value="">
            {tr("기본 곡선 ·")}{" "}
            {meta.hasLut && !meta.windows.length
              ? "VOI LUT"
              : tags.VOILUTFunction || (pet ? "LINEAR_EXACT" : "LINEAR")}
          </option>
          {meta.hasLut && <option value="TABLE">{tr("내장 VOI LUT")}</option>}
          <option>LINEAR</option>
          <option>LINEAR_EXACT</option>
          <option>SIGMOID</option>
        </select>
      )}
      {pet && (
        <>
          <Button variant="ghost" data-native-control
            aria-pressed={!!opts.hot}
            onClick={() => patch({ hot: !opts.hot, mask: false })}
          >
            {tr("PET 열 색상")}
          </Button>
          <p>
            {[meta.unit, tags.DecayCorrection, tags.CorrectedImage]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>
            {tr(
              "저장된 단위로 표시합니다. 투여량 기반 SUV 재계산은 하지 않습니다.",
            )}
          </p>
        </>
      )}
      {meta.stack && (ct || mr) && (
        <>
          <label>
            {ct ? tr("PET/CT 융합") : tr("MR 차감 · 현재 영상 − 기준 영상")}
            <select
              aria-label={ct ? tr("PET/CT 융합") : tr("MR 차감")}
              disabled={!meta.peers.length}
              value={opts.peer ?? -1}
              onChange={(e) => pair(+e.target.value)}
            >
              <option value={-1}>
                {meta.peers.length
                  ? tr("원본 단면")
                  : tr("동일 좌표계의 대상 없음")}
              </option>
              {meta.peers.map((id) => (
                <option key={id} value={id}>
                  {id + 1}. {seriesName(catalog.series[id])} ·{" "}
                  {catalog.series[id].unit}
                </option>
              ))}
            </select>
          </label>
          {peer && (
            <>
              {ct && (
                <>
                  <RangeControl
                    label={tr("PET 혼합")}
                    min={0}
                    max={1}
                    step={0.01}
                    value={opts.blend!}
                    output={Math.round(100 * opts.blend!) + "%"}
                    onValueChange={(blend) => patch({ blend })}
                  />
                  <div className="iv-hot-scale" />
                  <div className="iv-hot-values" key={opts.peer}>
                    {(["floor", "ceiling"] as const).map((field, i) => (
                      <Input data-native-control
                        key={field}
                        type="number"
                        step="any"
                        aria-label={i ? tr("PET 상한") : tr("PET 하한")}
                        defaultValue={opts[field]}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                        onBlur={(e) => {
                          const value = e.currentTarget.valueAsNumber;
                          if (
                            Number.isFinite(value) &&
                            (i ? value > opts.floor! : value < opts.ceiling!)
                          )
                            patch({ [field]: value });
                          else e.currentTarget.value = String(opts[field]);
                        }}
                      />
                    ))}
                    <span>{peer.unit}</span>
                  </div>
                </>
              )}
              <p>
                {tr("환자 좌표 기반 보간 · 움직임 보정 없음.")}{" "}
                {ct
                  ? tr("픽셀 값과 원형 ROI로 PET 보간값을 확인하세요.")
                  : tr(
                      "음수는 0으로 표시합니다. 촬영 순서와 신호 척도를 확인하세요.",
                    )}
              </p>
            </>
          )}
        </>
      )}
      {meta.stack && (
        <>
          <h2>
            <Layers />
            {tr("연속 단면 투영")}
          </h2>
          <select
            aria-label={tr("연속 단면 투영")}
            value={opts.radius ? opts.projection : ""}
            onChange={(e) => slab(e.target.value)}
          >
            <option value="">{tr("단일 단면")}</option>
            <option value="max">
              {mr ? "MRA · " : ""}
              {tr("최대 강도 MIP")}
            </option>
            <option value="min">{tr("최소 강도 MinIP")}</option>
            <option value="mean">{tr("평균 강도 AIP")}</option>
          </select>
          {!!opts.radius && (
            <>
              <RangeControl
                label={tr("앞뒤 단면 수")}
                min={1}
                max={Math.min(128, meta.dims[2] - 1)}
                value={opts.radius}
                output={"± " + opts.radius}
                onValueChange={(radius) => patch({ radius })}
              />
              <p>
                {tr("원본 기준")} {Math.max(0, index - opts.radius) + 1}–
                {Math.min(meta.dims[2], index + opts.radius + 1)}
                {tr("장 · 각 보기는 경계에서 범위를 줄입니다.")}
              </p>
            </>
          )}
          {mr && (
            <Button variant="ghost" data-native-control
              onClick={() => {
                patch({
                  peer: undefined,
                  radius: 0,
                  mask: false,
                  segmented: false,
                });
                changeLayout("MIP");
              }}
            >
              {tr("MRA 회전 MIP")}
            </Button>
          )}
        </>
      )}
      {!!opts.radius || peer || opts.sharpen || opts.hot ? (
        <p>{tr("표시용 처리 · 주석과 통계, 병변 검토는 원본 기준입니다.")}</p>
      ) : null}
    </section>
  );
}
