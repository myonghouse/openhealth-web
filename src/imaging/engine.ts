import type { Report, Prepared } from "./analysisWorker";
import { ThumbnailCache } from "@openhealth/imaging/dicom";
export * from "@openhealth/imaging/dicom";
export const messages: Record<string, string> = {
  lut: "지원하지 않는 LUT이거나 변환표가 올바르지 않습니다.",
  window: "표시 창과 픽셀 범위를 확인하세요.",
  registration:
    "동일한 환자, 검사, 공간 좌표계와 겹치는 영상 범위가 필요합니다.",
  overlay: "단면 강조와 다른 영상 처리는 함께 사용할 수 없습니다.",
  video: "이 영상은 지원하는 MP4 전송 형식이 아닙니다.",
  identity: "PACS 응답의 식별자가 요청과 다르거나 읽을 수 없습니다.",
  range: "신호 최솟값과 최댓값을 확인하세요.",
  region: "영역이 너무 작거나 영상 범위를 벗어났습니다.",
  duplicate: "이미 열려 있는 시리즈입니다.",
  incomplete: "추가 검사에 읽지 못한 파일이 있어 기존 검사만 유지했습니다.",
  busy: "앞선 작업이 끝날 때까지 기다려 주세요.",
  geometry: "입체 표면에는 두 장 이상의 연속 단면이 필요합니다.",
  limit:
    "파일 또는 영상이 메모리 한도를 초과했습니다. 시리즈를 나눠 열어 주세요.",
  unsupported:
    "표시할 수 있는 DICOM 영상이 없습니다. 파일과 압축 형식을 확인하세요.",
  zip: "ZIP 압축을 풀 수 없습니다.",
  mesh_limit: "표면이 너무 큽니다. 범위를 줄여 주세요.",
  no_surface: "선택한 영역에 표면이 없습니다.",
  point: "서로 다른 지점을 선택하세요.",
  engine: "영상 처리에 실패했습니다. 파일을 다시 열어 주세요.",
};
export class Engine {
  readonly reports = new Map<number, Report>();
  readonly previews = new ThumbnailCache(this);
  private worker = new Worker(new URL("./imaging.worker.ts", import.meta.url), {
    type: "module",
  });
  private seq = 0;
  private pending = new Map<
    number,
    {
      resolve: (result: unknown) => void;
      reject: (reason: string) => void;
      progress?: (value: number) => void;
    }
  >();
  private closed = false;
  constructor() {
    this.worker.onmessage = ({ data: { id, result, error, progress } }) => {
      const item = this.pending.get(id);
      if (!item) return;
      if (progress != null) {
        item.progress?.(progress);
        return;
      }
      this.pending.delete(id);
      if (error) item.reject(error);
      else item.resolve(result);
    };
    this.worker.onerror = () => this.close("engine");
  }
  request<T>(
    cmd: object,
    files?: File[],
    progress?: (n: number) => void,
    payload?: Uint8Array,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      if (this.closed) {
        reject("closed");
        return;
      }
      const id = ++this.seq;
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        progress,
      });
      this.worker.postMessage(
        { id, cmd, files, payload },
        payload ? [payload.buffer as ArrayBuffer] : [],
      );
    });
  }
  // Keep cached metadata synchronized with acknowledged Rust mutations.
  async commitReport(
    series: number,
    next?: Extract<Prepared, { report: Report }>,
  ) {
    await this.request(
      { op: next ? "segment" : "clear_segment", series },
      undefined,
      undefined,
      next?.mask,
    );
    if (this.closed) return;
    if (next) this.reports.set(series, next.report);
    else this.reports.delete(series);
  }
  close(reason = "closed") {
    this.closed = true;
    this.reports.clear();
    this.previews.clear();
    this.worker.terminate();
    this.pending.forEach((x) => x.reject(reason));
    this.pending.clear();
  }
}
export function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
