import { Button } from "@/components/ui/button";
import { RangeControl } from "@/imaging/RangeControl";
import { tr } from "@/i18n";
import { useState, useEffect, useRef } from "react";
import { SlidersHorizontal, ChartColumn, Download } from "lucide-react";
import {
  save,
  type Engine,
  type Series,
  type Options,
  type Plane,
  type Stats,
} from "./engine";
import {
  CameraControls,
  type CameraControlsProps,
} from "./workstation/CameraControls";
import { windows as presets } from "./presets";

type Props = {
  meta: Series;
  opts: Options;
  patch: (p: Partial<Options>) => void;
  engine: Engine;
  play: (p: boolean) => void;
  cameraControls: CameraControlsProps;
  planes: Plane[];

  showVolume: boolean;
  fail: (e: string) => void;
};
export default function Controls({
  meta,
  opts,
  patch,
  engine,
  play,
  cameraControls,
  planes,

  showVolume,
  fail,
}: Props) {
  const depth = meta.dims[2];
  const continuous =
    (opts.voi ||
      meta.tags.VOILUTFunction ||
      (meta.modality === "PT" ? "LINEAR_EXACT" : "LINEAR")) !== "LINEAR";
  const windows: [string, number, number][] = [
    ...meta.windows.map(([c, w], i): [string, number, number] => [
      "DICOM " + (i + 1) + " · " + c + " / " + w,
      c,
      w,
    ]),
    ...(meta.modality === "CT" || meta.modality === "MR" ? presets : []),
  ];
  const [stats, setStats] = useState<Stats>(),
    [busy, setBusy] = useState("");
  const { threshold, upper, start, end } = opts;
  const region = JSON.stringify({
    threshold,
    upper,
    start,
    end,
    segmented: opts.segmented,
    revision: opts.revision,
  });
  const latest = useRef(region);
  latest.current = region;
  useEffect(() => setStats(undefined), [region]);
  async function calculate(op: "stats" | "stl") {
    setBusy(op);
    play(false);
    cameraControls.setSpin(false);
    try {
      const cmd = { ...opts, mask: true, op };
      if (op === "stats") {
        const result = await engine.request<Stats>(cmd);
        if (region === latest.current) setStats(result);
      } else {
        const bytes = await engine.request<Uint8Array>(cmd);
        save(
          new Blob([bytes.buffer as ArrayBuffer], { type: "model/stl" }),
          "surface.stl",
        );
      }
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy("");
    }
  }
  const fine = continuous && meta.window[1] < 100;
  const lo = fine
      ? meta.window[0] - meta.window[1]
      : Math.min(-1024, Math.floor(meta.window[0] - meta.window[1])),
    hi = fine
      ? meta.window[0] + meta.window[1]
      : Math.max(3071, Math.ceil(meta.window[0] + meta.window[1]));
  return (
    <>
      {" "}
      {!meta.color && (
        <>
          <section>
            <h2>
              <SlidersHorizontal /> {tr("윈도우")}
            </h2>
            <select
              aria-label={tr("윈도우 프리셋")}
              value={windows.findIndex(
                ([, c, w]) => c === opts.center && w === opts.width,
              )}
              onChange={(e) => {
                const [, center, width] = windows[+e.target.value] ?? [
                  "",
                  ...meta.window,
                ];
                patch({ center, width, voi: undefined });
              }}
            >
              <option value={-1}>
                {opts.center === meta.window[0] && opts.width === meta.window[1]
                  ? tr("원본 설정")
                  : tr("원본 설정으로 복귀")}
              </option>
              {windows.map(([name], i) => (
                <option key={name} value={i}>
                  {tr(name)}
                </option>
              ))}
            </select>
            <RangeControl
              label={tr("중심 WC")}
              step={fine ? 0.001 : 1}
              value={opts.center}
              min={Math.min(lo, opts.center)}
              max={Math.max(hi, opts.center)}
              onValueChange={(center) => patch({ center })}
            />
            <RangeControl
              label={tr("폭 WW")}
              value={opts.width}
              step={fine ? 0.001 : 1}
              min={continuous ? 0.001 : 1}
              max={Math.max(hi - lo, opts.width)}
              onValueChange={(width) => patch({ width })}
            />
          </section>
          {showVolume && (
            <section>
              <CameraControls {...cameraControls} />
              {(planes.includes("volume") || planes.includes("mesh")) && (
                <RangeControl
                  label={tr("불투명도 %")}
                  min={1}
                  max={100}
                  value={Math.round(opts.opacity * 100)}
                  onValueChange={(v) => patch({ opacity: v / 100 })}
                />
              )}
              {planes.includes("mesh") && (
                <>
                  <RangeControl
                    label={tr("조명 %")}
                    min={20}
                    max={200}
                    value={Math.round(opts.light * 100)}
                    onValueChange={(v) => patch({ light: v / 100 })}
                  />
                  <RangeControl
                    label={tr("표면 평활화")}
                    min={0}
                    max={5}
                    value={opts.smooth}
                    onValueChange={(smooth) => patch({ smooth })}
                  />
                  <RangeControl
                    label={tr("샘플 간격")}
                    min={1}
                    max={4}
                    value={opts.stride}
                    onValueChange={(stride) => patch({ stride })}
                  />
                  <div className="iv-views">
                    <Button variant="ghost" data-native-control
                      aria-pressed={opts.wire}
                      onClick={() => patch({ wire: !opts.wire })}
                    >
                      {tr("모서리")}
                    </Button>
                    {["X", "Y", "Z"].map((title, k) => (
                      <Button variant="ghost" data-native-control
                        key={title}
                        aria-pressed={opts.clip?.[0] === k}
                        onClick={() =>
                          patch({
                            clip: opts.clip?.[0] === k ? undefined : [k, 50],
                          })
                        }
                      >
                        {title} {tr("절단")}
                      </Button>
                    ))}
                  </div>
                  {opts.clip && (
                    <>
                      <RangeControl
                        label={tr("절단면 %")}
                        min={0}
                        max={100}
                        value={opts.clip[1]}
                        onValueChange={(n) =>
                          patch({ clip: [opts.clip![0], n] })
                        }
                      />
                      <p>{tr("절단은 미리보기에만 적용됩니다.")}</p>
                    </>
                  )}
                </>
              )}
            </section>
          )}
          <section>
            {opts.segmented ? (
              <>
                <h2>
                  <ChartColumn />
                  {tr("분할 영역")}
                </h2>
                <p>{tr("주황색 마스크로 통계와 표면을 계산합니다.")}</p>
              </>
            ) : (
              <>
                {" "}
                <h2>
                  <ChartColumn /> {tr("밀도 범위")}{" "}
                  <label>
                    <input
                      type="checkbox"
                      disabled={opts.segmented}
                      checked={opts.mask}
                      onChange={(e) => patch({ mask: e.target.checked })}
                    />{" "}
                    {tr("단면 강조")}
                  </label>
                </h2>
                <RangeControl
                  label={tr("최솟값")}
                  value={threshold}
                  min={lo}
                  max={upper}
                  onValueChange={(threshold) => patch({ threshold })}
                />
                <RangeControl
                  label={tr("최댓값")}
                  value={upper}
                  min={threshold}
                  max={hi}
                  onValueChange={(upper) => patch({ upper })}
                />
              </>
            )}
            {depth > 1 && (
              <details>
                <summary>
                  {tr("단면 범위 ·")} {start + 1} – {end + 1}
                </summary>
                <RangeControl
                  label={tr("시작")}
                  min={1}
                  max={end + 1}
                  value={start + 1}
                  onValueChange={(n) => patch({ start: n - 1 })}
                />
                <RangeControl
                  label={tr("끝")}
                  min={start + 1}
                  max={depth}
                  value={end + 1}
                  onValueChange={(n) => patch({ end: n - 1 })}
                />
              </details>
            )}
            <div className="iv-actions">
              <Button variant="ghost" data-native-control disabled={!!busy} onClick={() => calculate("stats")}>
                {busy === "stats" ? tr("집계 중…") : tr("영역 통계")}
              </Button>
              {meta.stack && (
                <Button variant="ghost" data-native-control disabled={!!busy} onClick={() => calculate("stl")}>
                  <Download />
                  {busy === "stl" ? tr("생성 중…") : "STL"}
                </Button>
              )}
            </div>
            {stats && (
              <div role="status" className="iv-stats">
                {stats.count ? (
                  <>
                    {stats.count.toLocaleString()} voxels{" "}
                    {stats.ml != null && " · " + stats.ml.toFixed(1) + " mL"}
                    <br />
                    {tr("평균")} {stats.mean.toFixed(1)} ± {stats.sd.toFixed(1)}
                    <br />
                    {stats.min.toFixed(1)} ~ {stats.max.toFixed(1)}
                    <div>
                      {stats.bins.map((n, i) => (
                        <i
                          key={i}
                          title={
                            [
                              "< −1000",
                              "−1000 ~ −500",
                              "−500 ~ −100",
                              "−100 ~ 100",
                              "100 ~ 300",
                              "300 ~ 1000",
                              "≥ 1000",
                            ][i] +
                            " • " +
                            n
                          }
                          style={{
                            height: Math.max(
                              1,
                              (n / Math.max(...stats.bins)) * 36,
                            ),
                          }}
                        />
                      ))}
                    </div>
                  </>
                ) : (
                  tr("선택 범위에 값이 없습니다.")
                )}
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
