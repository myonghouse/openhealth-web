import { Button } from "@/components/ui/button";
import { cameraPresets, orbit, isProjection } from "@openhealth/imaging/dicom";
import type { CameraSettings } from "./CameraControls";
import { tr } from "@/i18n";
import { AnnotationList } from "./AnnotationList";
import { SeriesDetails } from "./SeriesDetails";
import { SeriesRail } from "./SeriesRail";
import { CineBar } from "./CineBar";
import { useCine } from "./useCine";
import type { SeriesState } from "./useStudy";
import { Modalities } from "../Modalities";
import Review from "../review/Review";
import { type Ledger, key as findingKey } from "../review/findings";
import "../review/review.css";
import Analysis from "../Analysis";

import { useEffect, useState, useCallback, useMemo } from "react";
import {
  ScanLine,
  RotateCw,
  Sun,
  Move,
  ZoomIn,
  Crosshair,
  Ruler,
  CircleDashed,
  Pencil,
  Type,
  Undo2,
  Contrast,
  FlipHorizontal2,
  FlipVertical2,
  RefreshCw,
  Triangle,
  MapPin,
  type LucideIcon,
} from "lucide-react";

import Viewport from "../Viewport";
import Controls from "../Controls";
import {
  Engine,
  type Catalog,
  type Mark,
  type Options,
  type Plane,
  type Point,
  type Series,
  type Tool,
  type Triple,
} from "../engine";

const tools: [Tool, string, LucideIcon][] = [
  ["pan", "이동", Move],
  ["zoom", "확대", ZoomIn],
  ["window", "창 조절", Sun],
  ["cross", "단면 연결", Crosshair],
  ["point", "픽셀 값", MapPin],
  ["length", "거리", Ruler],
  ["circle", "원형 ROI", CircleDashed],
  ["angle", "각도", Triangle],
  ["draw", "자유선", Pencil],
  ["text", "텍스트", Type],
];
const layouts: Record<string, Plane[]> = {
  split: ["axial", "volume"],
  "2D": ["axial"],
  MPR: ["axial", "coronal", "sagittal", "volume"],
  "CT 3D": ["volume"],
  MIP: ["mip"],
  mesh: ["mesh"],
};
const instructions: Partial<Record<Tool, string>> = {
  angle: "세 점을 차례로 선택",
  cross: "클릭으로 단면 위치 연결",
  text: "주석을 넣을 위치 선택",
  point: "픽셀 선택",
  pan: "드래그 이동 · 휠로 단면 탐색",
  window: "가로로 폭, 세로로 중심 조절",
  zoom: "위아래로 드래그 또는 휠로 확대",
};
const axisDefault = cameraPresets.oblique;

function initial(meta: Series, series: number): Options {
  return {
    series,
    center: meta.window[0],
    width: meta.window[1],
    invert: false,
    mask: false,
    threshold: meta.modality === "CT" ? 250 : Math.round(meta.window[0]),
    upper: Math.max(3071, Math.ceil(meta.window[0] + meta.window[1])),
    start: 0,
    end: meta.dims[2] - 1,
    opacity: 0.94,
    light: 1,
    wire: false,
    stride: 1,
    smooth: 0,
  };
}
export default function Workbench({
  views,
  catalog,
  engine,
  series,
  select,
  fail,
  marks,
  setMarks,
  ledger,
  append,
}: {
  views: Map<number, SeriesState>;
  ledger: Ledger;
  append: (catalog: Catalog) => void;
  marks: Mark[];
  setMarks: React.Dispatch<React.SetStateAction<Mark[]>>;
  catalog: Catalog;
  engine: Engine;
  series: number;
  select: (v: number) => void;
  fail: (s: string) => void;
}) {
  const meta = catalog.series[series],
    depth = meta.dims[2];
  const previous = views.get(series);
  const [review, setReview] = useState(false);
  const [opts, setOpts] = useState(
    () => previous?.opts ?? initial(meta, series),
  );
  const patch = useCallback(
    (o: Partial<Options>) =>
      setOpts((prev) => ({
        ...prev,
        ...((o.center != null || o.width != null) &&
        (prev.voi === "TABLE" ||
          (!prev.voi && meta.hasLut && !meta.windows.length))
          ? { voi: "LINEAR_EXACT" }
          : {}),
        ...(o.mask || o.segmented
          ? { radius: 0, peer: undefined, hot: false, sharpen: 0 }
          : {}),
        ...o,
      })),
    [meta],
  );
  const [position, setPosition] = useState<Triple>(
    () =>
      previous?.position ?? (meta.dims.map((n) => Math.floor(n / 2)) as Triple),
  );
  const [tool, setTool] = useState<Tool>("pan"),
    [camera, setCamera] = useState<Point>(previous?.camera ?? axisDefault);
  const [layout, setLayout] = useState(
      previous?.layout ?? (meta.stack ? "split" : "2D"),
    ),
    [transform, setTransform] = useState<Triple>(
      previous?.transform ?? [0, 1, 1],
    );
  const [solo, setSolo] = useState<Plane>(),
    [generation, reset] = useState(0);
  const [settings, configure] = useState<CameraSettings>(
    () => previous?.settings ?? { quality: 512, angles: [] },
  );
  const [spin, setSpin] = useState(false);
  const [global, setGlobal] = useState(false);
  const cine = useCine(meta, position[2], setPosition, previous);
  const { grid, play, tick, bookmarks, range, rate } = cine;
  useEffect(() => {
    views.set(series, {
      position,
      opts,
      camera,
      settings,
      layout,
      transform,
      bookmarks,
      range,
      rate,
    });
  }, [
    views,
    series,
    position,
    opts,
    camera,
    settings,
    layout,
    transform,
    bookmarks,
    range,
    rate,
  ]);
  useEffect(() => {
    if (!spin) return;
    const id = setInterval(() => {
      if (
        document.hidden ||
        grid.current?.querySelector(
          "canvas[data-projection]:not([data-rendered])",
        )
      )
        return;
      setCamera((a) => orbit(a, 3));
    }, 65);
    return () => clearInterval(id);
  }, [spin, grid]);
  useEffect(() => {
    if (review) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches("input,select,button,textarea"))
        return;
      if (["ArrowLeft", "ArrowDown"].includes(e.key)) tick(-1);
      else if (["ArrowRight", "ArrowUp"].includes(e.key)) tick(1);
      else if (e.key === "Escape") setSolo(undefined);
      else if (e.key === " " && depth > 1) {
        e.preventDefault();
        play((p) => !p);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [tick, depth, review]);
  const [rot, mx, my] = transform;
  const resetView = () => {
    setCamera(axisDefault);
    setTransform([0, 1, 1]);
    setPosition(meta.dims.map((n) => Math.floor(n / 2)) as Triple);
    setOpts(initial(meta, series));
    play(false);
    setSpin(false);
    setTool("pan");
    reset((n) => n + 1);
  };
  const planes = solo ? [solo] : layouts[layout],
    showVolume = planes.some(isProjection);
  const changeLayout = useCallback(
    (name: string) => {
      if (!["2D", "split", "MPR"].includes(name))
        patch({ peer: undefined, radius: 0 });
      setLayout(name);
      setSolo(undefined);
      setTool(name === "MPR" ? "cross" : "pan");
      play(false);
      setSpin(false);
    },
    [patch, play],
  );
  const findings = useMemo(
    () => ledger.list.filter((f) => f.reference === meta.reference),
    [ledger.list, meta.reference],
  );
  const rotate = useCallback((p: Point) => {
    setSpin(false);
    setCamera(p);
  }, []);
  const addMark = useCallback(
    (m: Mark) => setMarks((prev) => [...prev, m]),
    [setMarks],
  );
  const togglePane = useCallback(
    (plane: Plane) => {
      if (planes.length === 1) {
        if (solo) setSolo(undefined);
        else changeLayout(meta.stack ? "split" : "2D");
      } else setSolo(plane);
      play(false);
      setSpin(false);
    },
    [planes.length, solo, changeLayout, meta.stack, play],
  );
  return (
    <>
      {review && (
        <Review
          {...{ series, catalog, engine, ledger, append, fail }}
          options={opts}
          start={position[2]}
          back={(n) => {
            setReview(false);
            setPosition((p) => [p[0], p[1], n]);
          }}
        />
      )}
      <div style={{ display: review ? "none" : "contents" }}>
        <div className="iv-toolbar">
          <nav>
            <Button variant="ghost" data-native-control
              className="rv-open"
              onClick={() => {
                play(false);
                setSpin(false);
                setReview(true);
              }}
            >
              <ScanLine />
              {tr("병변 검토")}
            </Button>
            {Object.keys(layouts).map((name) => (
              <Button variant="ghost" data-native-control
                key={name}
                disabled={!meta.stack && name !== "2D"}
                aria-pressed={layout === name && !solo}
                onClick={() => changeLayout(name)}
              >
                {name === "CT 3D" && meta.modality !== "CT"
                  ? "3D"
                  : name === "split"
                    ? tr("분할")
                    : name === "mesh"
                      ? tr("메쉬")
                      : name}
              </Button>
            ))}
          </nav>
          <div className="iv-tools">
            {tools.map(([id, name, Icon]) => (
              <Button variant="ghost" data-native-control
                key={id}
                title={tr(name)}
                aria-label={tr(name)}
                aria-pressed={tool === id}
                disabled={
                  (planes.length === 1 &&
                    showVolume &&
                    id !== "zoom" &&
                    id !== "pan") ||
                  (!!opts.radius &&
                    !["zoom", "pan", "window", "cross"].includes(id)) ||
                  (id === "window" && meta.color)
                }
                onClick={() => {
                  setTool(id);
                  play(false);
                  setSpin(false);
                }}
              >
                <Icon />
              </Button>
            ))}
            <i />
            <Button variant="ghost" data-native-control
              disabled={showVolume && planes.length === 1}
              title={tr("반전")}
              aria-pressed={opts.invert}
              onClick={() => patch({ invert: !opts.invert })}
            >
              <Contrast />
            </Button>
            <Button variant="ghost" data-native-control
              disabled={showVolume && planes.length === 1}
              title={tr("시계 방향 회전")}
              onClick={() => setTransform([(rot + 90) % 360, mx, my])}
            >
              <RotateCw />
            </Button>
            <Button variant="ghost" data-native-control
              disabled={showVolume && planes.length === 1}
              title={tr("좌우 반전")}
              onClick={() =>
                setTransform(rot % 180 ? [rot, mx, -my] : [rot, -mx, my])
              }
            >
              <FlipHorizontal2 />
            </Button>
            <Button variant="ghost" data-native-control
              disabled={showVolume && planes.length === 1}
              title={tr("상하 반전")}
              onClick={() =>
                setTransform(rot % 180 ? [rot, -mx, my] : [rot, mx, -my])
              }
            >
              <FlipVertical2 />
            </Button>
            <Button variant="ghost" data-native-control
              title={tr("주석 실행 취소")}
              disabled={!marks.length}
              onClick={() => setMarks((m) => m.slice(0, -1))}
            >
              <Undo2 />
            </Button>
            <Button variant="ghost" data-native-control title={tr("보기 초기화")} onClick={resetView}>
              <RefreshCw />
            </Button>
          </div>
        </div>
        <div className="iv-main">
          <SeriesRail {...{ catalog, engine, series, select }} />
          <div className="iv-stage">
            <div ref={grid} className={"iv-grid iv-n" + planes.length}>
              {planes.map((plane) => (
                <Viewport
                  findings={findings}
                  key={plane + generation}
                  {...{
                    plane,
                    engine,
                    opts,
                    meta,
                    tool,
                    marks,
                    position,
                    setPosition,
                    quality: isProjection(plane) ? settings.quality : 512,
                    camera: isProjection(plane) ? camera : axisDefault,
                    spin: isProjection(plane) && spin,
                    transform,
                    global,
                    patch,
                    fail,
                  }}
                  setCamera={rotate}
                  solo={planes.length === 1}
                  toggle={togglePane}
                  add={addMark}
                />
              ))}
            </div>
            <CineBar
              {...{ meta, cine, global, setGlobal }}
              index={position[2]}
              hint={
                tr(instructions[tool] || "") ||
                tr("단면 위에 드래그하여 그리기")
              }
            />
          </div>
          <aside>
            <SeriesDetails {...{ meta, catalog, series, select }} />
            <Modalities
              {...{ catalog, engine, meta, opts, patch, changeLayout, fail }}
              index={position[2]}
            />
            {meta.stack && meta.modality === "CT" && (
              <Analysis
                {...{ meta, opts, patch, position, engine }}
                pause={() => {
                  play(false);
                  setSpin(false);
                }}
                showMesh={() => changeLayout("mesh")}
                mark={(p, diameter, imported) => {
                  const [x, y, z] = p,
                    [dx, dy, dz] = meta.spacing,
                    [w, h, d] = meta.dims;
                  const r = Math.max(diameter / 2, Math.max(dx, dy) * 2);
                  ledger.commit([
                    ...ledger.list,
                    {
                      id: findingKey(),
                      reference: meta.reference,
                      track: findingKey(),
                      shape: "ellipse",
                      points: [
                        [
                          Math.max(0, x + 0.5 - r / dx),
                          Math.max(0, y + 0.5 - r / dy),
                        ],
                        [
                          Math.min(w, x + 0.5 + r / dx),
                          Math.min(h, y + 0.5 + r / dy),
                        ],
                      ],
                      first: Math.max(0, z - Math.floor(r / dz)),
                      last: Math.min(d - 1, z + Math.floor(r / dz)),
                      anchor: z,
                      label: tr("결절 후보 ") + (ledger.list.length + 1),
                      status: "검토 필요",
                      note: imported
                        ? tr("외부 분석 후보 · 수동 확인 필요")
                        : tr("DeepOpenLung 후보 · 수동 확인 필요"),
                      low: Math.floor(meta.window[0] - meta.window[1] / 2),
                      high: Math.ceil(meta.window[0] + meta.window[1] / 2),
                    },
                  ]);
                  setPosition(p);
                  play(false);
                  setSpin(false);
                  setReview(true);
                }}
                locate={(p) => {
                  setPosition(p);
                  changeLayout("MPR");
                }}
              />
            )}
            <Controls
              {...{
                meta,
                opts,
                patch,
                engine,
                play,
                planes,
                cameraControls: {
                  spin,
                  setSpin,
                  camera,
                  rotate,
                  settings,
                  configure,
                },
                showVolume,
                fail,
              }}
            />
            <AnnotationList
              {...{ meta, marks, setMarks, position, setPosition, setSolo }}
            />
          </aside>
        </div>
      </div>
    </>
  );
}
