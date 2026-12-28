import { Button } from "@/components/ui/button";
import { SeriesSelect } from "./SeriesSelect";
import { seriesName } from "@/imaging/seriesName";
import { tr } from "@/i18n";
import type { VideoState } from "./useStudy";
import { useLayoutEffect, useRef, useState } from "react";
import { Camera, Bookmark } from "lucide-react";
import { save, type Engine, type Catalog } from "../engine";
import { SeriesRail } from "./SeriesRail";

export function VideoStudy(props: {
  videos: Map<number, VideoState>;
  engine: Engine;
  catalog: Catalog;
  series: number;
  select: (i: number) => void;
}) {
  const { engine, catalog, series, select, videos } = props,
    meta = catalog.series[series];
  const previous = videos.get(series);
  const video = useRef<HTMLVideoElement>(null);
  const [problem, report] = useState(""),
    [marks, set] = useState<number[]>(previous?.marks ?? []),
    [ready, loaded] = useState(false);
  const restored = useRef(false);
  const current = useRef<VideoState>({
    time: previous?.time ?? 0,
    rate: previous?.rate ?? 1,
    marks,
  });
  useLayoutEffect(() => {
    current.current.marks = marks;
  }, [marks]);
  useLayoutEffect(() => {
    let alive = true,
      url = "";
    const el = video.current!;
    engine
      .request<Uint8Array>({ op: "video", series })
      .then((bytes) => {
        if (!alive) return;
        url = URL.createObjectURL(
          new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "video/mp4" }),
        );
        el.src = url;
      })
      .catch(() => {
        if (alive) report(tr("동영상을 불러올 수 없습니다."));
      });
    return () => {
      alive = false;
      // timeupdate may not fire before an immediate series switch.
      if (restored.current) {
        current.current.time = el.currentTime;
        current.current.rate = el.playbackRate;
        restored.current = false;
      }
      videos.set(series, { ...current.current });
      el.pause();
      el.removeAttribute("src");
      el.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [engine, series, videos]);
  function frame() {
    const el = video.current!;
    if (el.readyState < 2 || el.seeking) return;
    el.pause();
    const captured = el.currentTime;
    const c = document.createElement("canvas");
    c.width = el.videoWidth;
    c.height = el.videoHeight;
    c.getContext("2d")!.drawImage(el, 0, 0);
    c.toBlob((blob) => {
      if (blob) save(blob, "frame-" + captured.toFixed(3) + ".png");
    });
  }
  return (
    <div className="iv-main">
      <SeriesRail {...props} />
      <div className="iv-stage ws-video">
        <video
          aria-label={tr("DICOM 동영상")}
          controls
          playsInline
          muted
          ref={video}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            el.playbackRate = current.current.rate;
            el.currentTime = Math.min(current.current.time, el.duration);
            restored.current = true;
          }}
          onLoadedData={() => loaded(true)}
          onError={(e) => {
            if (e.currentTarget.hasAttribute("src"))
              report(tr("이 브라우저에서 재생할 수 없는 영상 형식입니다."));
          }}
        />
        {problem && <p role="alert">{problem}</p>}
        <div className="iv-cine">
          <Button variant="ghost" data-native-control disabled={!ready} onClick={frame}>
            <Camera />
            {tr("프레임 PNG")}
          </Button>
          <Button variant="ghost" data-native-control
            disabled={!ready}
            onClick={() => {
              const t = video.current!.currentTime;
              set((m) => [...new Set([...m, t])].sort((a, b) => a - b));
            }}
          >
            <Bookmark />
            {tr("위치 저장")}
          </Button>
          <select
            aria-label={tr("동영상 재생 속도")}
            defaultValue={previous?.rate ?? 1}
            disabled={!ready}
            onChange={(e) => {
              video.current!.playbackRate = Number(e.target.value);
            }}
          >
            {[0.25, 0.5, 1, 1.5, 2].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </div>
      </div>
      <aside>
        <section>
          <h2>{seriesName(meta)}</h2>
          <SeriesSelect {...{ catalog, series, select }} />
          <p>
            {meta.date} · {meta.dims.join(" × ")}
          </p>
          <p>{tr("브라우저에서 로컬 재생 · 시간 위치는 초 단위입니다.")}</p>
        </section>
        <section>
          <h2>
            {tr("저장한 위치")}
            <em>{marks.length}</em>
          </h2>
          {marks.map((t) => (
            <Button variant="ghost" data-native-control
              disabled={!ready}
              className="iv-note"
              key={t}
              onClick={() => {
                video.current!.pause();
                video.current!.currentTime = t;
              }}
            >
              {t.toFixed(3)} s
            </Button>
          ))}
        </section>
      </aside>
    </div>
  );
}
