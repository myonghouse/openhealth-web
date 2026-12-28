import { memo, useLayoutEffect, useRef } from "react";
import { useLocale } from "@/i18n";
import { Button } from "@/components/ui/button";
import type { FramePreview } from "./clinic_pb";

export const EvidencePreview = memo(function EvidencePreview({
  row,
  close,
}: {
  row: FramePreview;
  close: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ko = useLocale() === "ko";
  useLayoutEffect(() => {
    const ctx = canvas.current!.getContext("2d")!;
    const pixels = ctx.createImageData(row.width, row.height);
    for (let i = 0; i < row.gray8.length; i++) {
      const offset = 4 * i;
      pixels.data[offset] =
        pixels.data[offset + 1] =
        pixels.data[offset + 2] =
          row.gray8[i];
      pixels.data[offset + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  }, [row]);
  const f = row.identity!.frame!;
  return (
    <figure
      aria-label={ko ? "근거 프레임" : "Evidence frame"}
      className="grid gap-2"
    >
      <figcaption>
        {ko ? "참고용 미리보기" : "Reference preview"} · {f.sopUid} #
        {f.frameNumber}/{row.frameCount}
      </figcaption>
      <div className="relative w-fit max-w-full">
        <canvas
          ref={canvas}
          width={row.width}
          height={row.height}
          className="block h-auto max-w-full"
        />
        {row.points.map((p, i) => (
          <span
            key={p.annotation!.annotationId}
            aria-hidden="true"
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-black px-1 text-xs text-white"
            style={{
              left: ((p.x! + 0.5) / row.width) * 100 + "%",
              top: ((p.y! + 0.5) / row.height) * 100 + "%",
            }}
          >
            {i + 1}
          </span>
        ))}
      </div>
      {row.points.map((p, i) => (
        <p key={p.annotation!.annotationId}>
          {i + 1} · {p.annotation!.input!.label} · ({p.x}, {p.y})
        </p>
      ))}
      <Button variant="outline" onClick={close}>
        {ko ? "미리보기 닫기" : "Close preview"}
      </Button>
    </figure>
  );
});
