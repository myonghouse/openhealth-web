import { Button } from "@/components/ui/button";
import { requestLimit, sourceGrid } from "@openhealth/imaging/analysis";
import { tr } from "@/i18n";
import type { Series, Options } from "./engine";
import type { Report } from "./analysisWorker";
import { saveAnalysis } from "./useAnalysis";
import { FileDown } from "lucide-react";
export function AnalysisFiles({
  meta,
  opts,
  busy,
  result,
  request,
  load,
}: {
  meta: Series;
  opts: Options;
  busy: boolean;
  result?: Report;
  request: () => void;
  load: (file: File) => void;
}) {
  try {
    sourceGrid(meta);
  } catch {
    return (
      <p>
        {tr("AI 파일 교환에는 식별 가능한 표준 축상 CT 시리즈가 필요합니다.")}
      </p>
    );
  }
  if (!globalThis.crypto?.subtle)
    return <p>{tr("AI 파일 교환에는 HTTPS 또는 localhost가 필요합니다.")}</p>;
  const size = meta.dims[0] * meta.dims[1] * (opts.end - opts.start + 1);
  return (
    <div className="iv-exchange">
      <strong>{tr("AI 파일 교환")} · OHAI v1</strong>
      <p>
        {tr("요청 파일에 원본 영상 값이 포함됩니다. 민감한 파일로 취급하세요.")}
      </p>
      <Button variant="ghost" data-native-control disabled={busy || size > requestLimit} onClick={request}>
        <FileDown />
        {tr("AI 요청 내보내기")} · {(size / 262144).toFixed(1)} MiB
      </Button>
      {size > requestLimit && (
        <p>{tr("단면 범위를 줄이세요. 요청 영상은 최대 64 MiB입니다.")}</p>
      )}
      <label className="iv-analysis-file">
        {tr("AI 결과 가져오기")}
        <input
          aria-label={tr("AI 결과 가져오기")}
          type="file"
          accept=".ohai"
          disabled={busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) load(file);
          }}
        />
      </label>
      {result?.archive && (
        <Button variant="ghost" data-native-control
          disabled={busy}
          onClick={() => saveAnalysis(result.archive!, "result")}
        >
          <FileDown />
          {tr("AI 결과 내보내기")}
        </Button>
      )}
    </div>
  );
}
