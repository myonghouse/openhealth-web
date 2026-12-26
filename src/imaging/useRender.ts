import { FrameRenderer } from "@openhealth/imaging/dicom";
import { useRef, useLayoutEffect, useEffectEvent, type RefObject } from "react";
import type { Engine } from "./engine";
export function useRender(
  engine: Engine,
  cmd: string,
  w: number,
  h: number,
  fail: (e: string) => void,
  exportButton?: RefObject<HTMLButtonElement | null>,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<FrameRenderer | null>(null);
  const report = useEffectEvent(fail);
  useLayoutEffect(() => {
    const target = canvas.current!;
    const painter = (renderer.current ??= new FrameRenderer(
      target,
      report,
      (ready) => {
        if (exportButton?.current) exportButton.current.disabled = !ready;
      },
    ));
    return painter.render(engine, cmd, w, h);
  }, [engine, cmd, w, h, exportButton]);
  return canvas;
}
