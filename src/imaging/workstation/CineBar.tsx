import { Button } from "@/components/ui/button";
import { tr } from "@/i18n";
import { Bookmark, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import type { Series } from "../engine";
import { timestamp, type useCine } from "./useCine";
export function CineBar({
  meta,
  index,
  cine,
  hint,
  global,
  setGlobal,
}: {
  meta: Series;
  index: number;
  cine: ReturnType<typeof useCine>;
  hint: string;
  global: boolean;
  setGlobal: (v: boolean) => void;
}) {
  const {
    play,
    playing,
    rate,
    setRate,
    tick,
    bookmarks,
    toggle,
    seek,
    range,
    setRange,
  } = cine;
  const depth = meta.dims[2],
    last = depth - 1;
  const time = timestamp(meta, index);
  const original = meta.times.length
    ? tr("원본 간격")
    : meta.fps
      ? Number(meta.fps.toFixed(2)) + " fps"
      : "8 fps";
  const step = (by: number) => {
    play(false);
    tick(by);
  };
  return (
    <>
      {depth > 1 && (
        <div className="ws-bookmarks">
          <Button variant="ghost" data-native-control
            title={tr("프레임 북마크")}
            aria-pressed={bookmarks.includes(index)}
            onClick={toggle}
          >
            <Bookmark /> {index + 1} / {depth}
          </Button>
          {meta.cine && time != null && (
            <time>{(time / 1000).toFixed(2)} s</time>
          )}
          {bookmarks.map((z) => (
            <Button variant="ghost" data-native-control
              key={z}
              aria-label={tr("북마크 ") + (z + 1)}
              onClick={() => seek(z)}
              aria-pressed={index === z}
            >
              {z + 1}
            </Button>
          ))}
          {depth > 2 && (
            <div>
              <Button variant="ghost" data-native-control
                disabled={index >= range[1]}
                onClick={() => setRange([index, range[1]])}
              >
                {tr("시작")} {range[0] + 1}
              </Button>
              <Button variant="ghost" data-native-control
                disabled={index <= range[0]}
                onClick={() => setRange([range[0], index])}
              >
                {tr("끝")} {range[1] + 1}
              </Button>
              <Button variant="ghost" data-native-control
                title={tr("전체 구간")}
                onClick={() => setRange([0, last])}
              >
                {tr("전체")}
              </Button>
            </div>
          )}
        </div>
      )}
      <div className="iv-cine">
        {depth > 1 && (
          <>
            <Button variant="ghost" data-native-control title={tr("이전 프레임")} onClick={() => step(-1)}>
              <ChevronLeft />
            </Button>
            <Button variant="ghost" data-native-control
              title={playing ? tr("일시 정지") : tr("연속 재생")}
              onClick={() => play(!playing)}
            >
              {playing ? <Pause /> : <Play />}
            </Button>
            <Button variant="ghost" data-native-control title={tr("다음 프레임")} onClick={() => step(1)}>
              <ChevronRight />
            </Button>
            <select
              aria-label={tr("재생 속도")}
              value={rate || (!meta.times.length && meta.fps ? meta.fps : 0)}
              onChange={(e) => setRate(+e.target.value)}
            >
              <option value={!meta.times.length && meta.fps ? meta.fps : 0}>
                {original}
              </option>
              {[1, 4, 8, 12, 16, 24, 30, 60]
                .filter((n) => meta.times.length || n !== meta.fps)
                .map((n) => (
                  <option key={n} value={n}>
                    {n} fps
                  </option>
                ))}
            </select>
          </>
        )}
        <span>{hint}</span>
        {depth > 1 && (
          <label>
            <input
              type="checkbox"
              checked={global}
              onChange={(e) => setGlobal(e.target.checked)}
            />{" "}
            {tr("모든 단면에 주석")}
          </label>
        )}
      </div>
    </>
  );
}
