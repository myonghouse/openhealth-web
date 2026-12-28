import { Button } from "@/components/ui/button";
import { tr } from "@/i18n";
import { useAnalysis } from "./useAnalysis";
import { AnalysisFiles } from "./AnalysisFiles";
import type { Task } from "@openhealth/imaging/analysis";
import { ScanLine } from "lucide-react";
import type { Engine, Series, Options, Triple } from "./engine";
type Props = {
  engine: Engine;
  meta: Series;
  opts: Options;
  patch: (o: Partial<Options>) => void;
  position: Triple;
  locate: (p: Triple) => void;
  mark: (p: Triple, diameter: number, imported: boolean) => void;
  showMesh: () => void;
  pause: () => void;
};
export default function Analysis({
  engine,
  meta,
  opts,
  patch,
  position,
  locate,
  mark,
  showMesh,
  pause,
}: Props) {
  const {
    kind,
    select,
    models,
    setModels,
    busy,
    status,
    result,
    run,
    cancel,
    committing,
  } = useAnalysis(engine, meta, opts, position, patch, pause);
  const focus = result?.focus;
  const names =
    kind === "liver"
      ? ["livermask_parenchyma.onnx"]
      : kind === "lung"
        ? ["lungmask_r231.onnx"]
        : ["lungmask_r231.onnx", "dol_detector.onnx"];
  return (
    <section>
      <h2>
        <ScanLine />
        {tr("로컬 ONNX 분석")}
      </h2>
      <details>
        <summary>{tr("폐 · 간 · 결절 후보")}</summary>
        <p>
          {tr(
            "연구용 모형 출력입니다. 선택한 단면 범위에 적용하며 진단에 사용할 수 없습니다.",
          )}
        </p>
        <select
          aria-label={tr("분석 종류")}
          disabled={busy}
          value={kind}
          onChange={(e) => select(e.target.value as Task)}
        >
          <option value="lung">{tr("폐 분할 · LungMask")}</option>
          <option value="liver">{tr("간 분할 · LiverMask")}</option>
          <option value="nodule">
            {tr("폐 분할 + 결절 후보 · DeepOpenLung")}
          </option>
        </select>
        {kind === "nodule" && (
          <p>
            {tr(
              "MPR 교차점 중심 144 mm 정육면체 한 구역만 검사합니다. 주황색은 폐 분할 영역입니다.",
            )}
          </p>
        )}
        {names.map((name, i) => (
          <label key={kind + i} className="iv-model">
            {name}
            <input
              disabled={busy}
              type="file"
              accept=".onnx"
              onChange={(e) => {
                const m = [...models];
                m[i] = e.target.files![0];
                setModels(m);
              }}
            />
          </label>
        ))}
        <div className="iv-actions">
          {busy ? (
            <Button variant="ghost" data-native-control disabled={committing} onClick={cancel}>
              {tr("취소")}
            </Button>
          ) : (
            <Button variant="ghost" data-native-control
              disabled={names.some((n, i) => n !== models[i]?.name)}
              onClick={() => run("infer")}
            >
              {tr("로컬 분석 실행")}
            </Button>
          )}
        </div>
        <AnalysisFiles
          {...{ meta, opts, busy, result }}
          request={() => run("ai_request")}
          load={(f) => run("ai_import", f)}
        />
        <p role="status">{tr(status)}</p>
        {result && (
          <>
            <p>
              <strong>
                {tr(result.imported ? "외부 분석 결과" : "로컬 분석 결과")}
              </strong>{" "}
              · {result.kind}
            </p>
            <p>
              {result.count
                ? tr("분할 영역 ") + result.count.toLocaleString() + " voxels"
                : tr("영역 없음")}{" "}
              · {result.start + 1}–{result.end + 1}
            </p>
            <Button variant="ghost" data-native-control disabled={busy} onClick={() => run("clear_segment")}>
              {tr("분할 결과 지우기")}
            </Button>
          </>
        )}
        {result && focus && (
          <>
            <label>
              <input
                type="checkbox"
                checked={!!opts.segmented}
                onChange={(e) =>
                  patch({ segmented: e.target.checked, mask: false })
                }
              />
              {tr("분할 표시 · 3D 및 STL 적용")}
            </label>
            <div className="iv-actions">
              <Button variant="ghost" data-native-control
                disabled={busy}
                onClick={() => {
                  patch({
                    segmented: true,
                    mask: false,
                    start: result.start,
                    end: result.end,
                  });
                  locate(focus);
                }}
              >
                {tr("최대 분할 단면")}
              </Button>
              <Button variant="ghost" data-native-control
                disabled={busy}
                onClick={() => {
                  patch({
                    segmented: true,
                    mask: false,
                    start: result.start,
                    end: result.end,
                    stride: 1,
                  });
                  showMesh();
                }}
              >
                {tr("분할 3D 표면")}
              </Button>
            </div>
            {result.kind === "nodule" && (
              <p>
                {tr("후보")} {result.candidates.length}
                {tr("개 · 최대 20개")}
              </p>
            )}
            {result.candidates.map((c, i) => (
              <div key={i} className="iv-actions">
                <Button variant="ghost" data-native-control className="iv-note" onClick={() => locate(c.position)}>
                  {tr("후보")} {i + 1} {tr("· 단면")} {c.position[2] + 1} ·{" "}
                  {c.diameter.toFixed(1)} mm
                </Button>
                <Button variant="ghost" data-native-control
                  onClick={() => mark(c.position, c.diameter, result.imported)}
                >
                  {tr("검토 표시")}
                </Button>
              </div>
            ))}
          </>
        )}
      </details>
    </section>
  );
}
