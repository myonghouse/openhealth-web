import { Button } from "@/components/ui/button";
import {
  orbit,
  projectionSize,
  type ProjectionSize,
  frameReady,
  imagePoint,
  isProjection,
  renderCommand,
} from "@openhealth/imaging/dicom";
import { tr, useLocale } from "@/i18n";
import { useRender } from "./useRender";
import { Outline } from "./review/Frames";
import { type Finding, inFrame } from "./review/findings";
import { memo, useEffect, useRef, useState, type PointerEvent } from "react";
import { Camera, Expand, Minimize } from "lucide-react";
import {
  axes,
  clamp,
  save,
  type Engine,
  type Mark,
  type Measurement,
  type Options,
  type Plane,
  type Point,
  type Series,
  type Tool,
  type Triple,
} from "./engine";

type Props = {
  plane: Plane;
  meta: Series;
  engine: Engine;
  opts: Options;
  position: Triple;
  tool: Tool;
  marks: Mark[];
  findings: Finding[];
  quality: ProjectionSize;
  camera: Point;
  spin: boolean;
  transform: Triple;
  global: boolean;
  solo: boolean;
  setPosition: (p: Triple) => void;
  setCamera: (p: Point) => void;
  patch: (o: Partial<Options>) => void;
  add: (m: Mark) => void;
  fail: (e: string) => void;
  toggle: (plane: Plane) => void;
};
const names = {
  axial: "원본 단면",
  coronal: "관상면",
  sagittal: "시상면",
  volume: "볼륨 렌더링",
  mesh: "표면 메쉬",
  mip: "최대 강도 투영",
};
const codes = {
  axial: "AX",
  coronal: "COR",
  sagittal: "SAG",
  volume: "3D",
  mesh: "STL",
  mip: "MIP",
};

function Viewport({
  plane,
  meta,
  engine,
  opts,
  position,
  tool,
  marks,
  findings,
  camera,
  quality,
  spin,
  transform,
  global,
  solo,
  setPosition,
  setCamera,
  patch,
  add,
  fail,
  toggle,
}: Props) {
  useLocale();
  const volume = isProjection(plane);
  const [u, v, a] = volume ? axes.axial : axes[plane];
  const reformat = plane === "coronal" || plane === "sagittal";
  const direction = meta.axes[a][1];
  const label = reformat
    ? ({
        A: tr("관상면"),
        P: tr("관상면"),
        H: tr("축상면"),
        F: tr("축상면"),
        R: tr("시상면"),
        L: tr("시상면"),
      }[direction] ?? tr("사선 재구성"))
    : tr(names[plane]);
  const code = reformat
    ? ({ A: "COR", P: "COR", H: "AX", F: "AX", R: "SAG", L: "SAG" }[
        direction
      ] ?? "MPR")
    : codes[plane];
  const index = volume ? 0 : position[a];
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1),
    [move, setMove] = useState<Point>([0, 0]);
  const [points, setPoints] = useState<Point[]>([]);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ p: Point; previous: Point } | null>(null);
  const size = volume ? projectionSize(quality, dragging || spin) : 0;
  const w = volume ? size : meta.dims[u],
    h = volume ? size : meta.dims[v];
  const dx = volume ? 1 : meta.spacing[u],
    dy = volume ? 1 : meta.spacing[v];
  const ratio = (w * dx) / (h * dy);
  const [rot, mx, my] = volume ? [0, 1, 1] : transform;
  const continuous =
    (opts.voi ||
      meta.tags.VOILUTFunction ||
      (meta.modality === "PT" ? "LINEAR_EXACT" : "LINEAR")) !== "LINEAR";
  const step = continuous ? Math.max(0.0001, meta.window[1] / 250) : 3;
  const cmd = renderCommand(plane, opts, index, size, camera);
  const exportButton = useRef<HTMLButtonElement>(null);
  const canvas = useRender(engine, cmd, w, h, fail, exportButton);
  useEffect(() => {
    setPoints([]);
    drag.current = null;
    setDragging(false);
  }, [tool, index]);
  const onSlice = (i: number) => {
    const pos: Triple = [...position];
    pos[a] = clamp(i, meta.dims[a] - 1);
    setPosition(pos);
  };
  const locator = (e: PointerEvent) =>
    imagePoint(svg.current!, e, w, h, "voxel");
  const mark = (ps: Point[], label = ""): Mark => ({
    points: ps,
    plane,
    index: global ? -1 : index,
    tool,
    label,
  });
  async function finish(ps: Point[]) {
    setPoints([]);
    if (tool === "draw") {
      if (ps.length > 1) add(mark(ps));
      return;
    }
    if (tool === "text") {
      const label = prompt(tr("주석 내용"))?.trim();
      if (label) add(mark(ps, label.slice(0, 100)));
      return;
    }
    try {
      const m = await engine.request<Measurement>({
        op: "measure",
        series: opts.series,
        index,
        plane,
        mode: tool,
        peer: ["point", "circle"].includes(tool) ? opts.peer : undefined,
        points: ps,
      });
      const label = m.roi
        ? "μ " +
          m.roi.mean.toFixed(1) +
          " ± " +
          m.roi.sd.toFixed(1) +
          " • " +
          m.roi.count +
          " px" +
          (m.pairedRoi === undefined
            ? ""
            : m.pairedRoi === null
              ? tr(" · 범위 밖")
              : tr(" · 보간 μ ") +
                m.pairedRoi.mean.toFixed(2) +
                tr(" 최대 ") +
                m.pairedRoi.max.toFixed(2) +
                " " +
                m.pairedUnit +
                " (" +
                m.pairedRoi.count +
                "/" +
                m.roi.count +
                ")")
        : m.angle != null
          ? m.angle.toFixed(1) + "°"
          : m.length != null
            ? m.length.toFixed(1) + " " + m.unit
            : m.value.toFixed(2) +
              " " +
              meta.unit +
              (m.pairedValue === undefined
                ? ""
                : m.pairedValue === null
                  ? tr(" · 범위 밖")
                  : " · " + m.pairedValue.toFixed(2) + " " + m.pairedUnit);
      add(mark(ps, label));
    } catch (e) {
      fail(String(e));
    }
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (
      !volume &&
      !["pan", "window", "zoom"].includes(tool) &&
      !frameReady(canvas.current, cmd)
    )
      return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = locator(e);
    if (!volume) {
      if (tool === "cross") {
        const pos: Triple = [...position];
        pos[u] = Math.floor(p[0]);
        pos[v] = v === 2 ? h - 1 - Math.floor(p[1]) : Math.floor(p[1]);
        setPosition(pos);
        return;
      }
      if (tool === "angle") {
        const ps = [...points, p];
        if (ps.length === 3) void finish(ps);
        else setPoints(ps);
        return;
      }
      if (tool === "text" || tool === "point") {
        void finish([p]);
        return;
      }
      if (["draw", "length", "circle"].includes(tool)) setPoints([p]);
    }
    drag.current = { p, previous: [e.clientX, e.clientY] };
    setDragging(true);
  };
  function motion(e: PointerEvent) {
    if (!drag.current || !e.isPrimary) return;
    const { previous, p } = drag.current;
    const x = e.clientX - previous[0],
      y = e.clientY - previous[1];
    drag.current.previous = [e.clientX, e.clientY];
    if (tool === "zoom")
      setZoom((z) => clamp(z * Math.exp(-y / 130), 10, 0.25));
    else if (volume) setCamera(orbit(camera, x * 0.6, -y * 0.6));
    else if (tool === "pan") setMove(([l, t]) => [l + x, t + y]);
    else if (tool === "window")
      patch({
        width: Math.max(continuous ? 0.001 : 1, opts.width + x * step),
        center: opts.center - y * step,
      });
    else if (tool === "draw") {
      const q = locator(e);
      setPoints((ps) => [...ps, q]);
    } else setPoints([p, locator(e)]);
  }
  function up(e: PointerEvent) {
    if (!e.isPrimary || !drag.current) return;
    if (!volume && ["draw", "length", "circle"].includes(tool))
      void finish(tool === "draw" ? points : [drag.current.p, locator(e)]);
    drag.current = null;
    setDragging(false);
  }
  const scale = w / 480;
  function overlay(m: Mark, i: number) {
    const [[x, y], q] = m.points;
    const sx = meta.calibrated ? dx : 1,
      sy = meta.calibrated ? dy : 1;
    const r = q ? Math.hypot((q[0] - x) * sx, (q[1] - y) * sy) : 0;
    return (
      <g key={i} fill="none" stroke="#ffce70" strokeWidth={1.6 * scale}>
        {m.tool === "circle" ? (
          <ellipse cx={x} cy={y} rx={r / sx} ry={r / sy} />
        ) : (
          <polyline points={m.points.join(" ")} />
        )}
        <circle cx={x} cy={y} r={2 * scale} fill="#ffce70" />
        {m.label && (
          <text
            x={0}
            y={0}
            transform={
              "translate(" +
              x +
              " " +
              y +
              ") scale(" +
              mx +
              " " +
              (my * dx) / dy +
              ") rotate(" +
              -rot +
              ")"
            }
            fill="#ffdf97"
            stroke="#111"
            paintOrder="stroke"
            strokeWidth={2.8 * scale}
            fontSize={14 * scale}
            dy={-7 * scale}
            textAnchor={x > w * 0.62 ? "end" : "start"}
          >
            {m.label}
          </text>
        )}
      </g>
    );
  }
  const edge = [
    meta.axes[v][v === 2 ? 1 : 0],
    meta.axes[u][1],
    meta.axes[v][v === 2 ? 0 : 1],
    meta.axes[u][0],
  ];
  if (mx < 0) [edge[1], edge[3]] = [edge[3], edge[1]];
  if (my < 0) [edge[0], edge[2]] = [edge[2], edge[0]];
  const exportImage = () => {
    if (!frameReady(canvas.current, cmd)) return;
    canvas.current?.toBlob((b) => {
      if (b) save(b, plane + ".png");
    });
  };
  const crossY = (v === 2 ? h - 1 - position[v] : position[v]) + 0.5;
  return (
    <section className="iv-pane" aria-label={label}>
      <div className="iv-pane-top">
        <strong>{code}</strong>
        {label}
        {!volume &&
          (opts.peer != null ||
            !!opts.radius ||
            !!opts.sharpen ||
            opts.hot) && (
            <strong>
              {opts.peer != null
                ? meta.modality === "MR"
                  ? tr("MR 차감")
                  : "PET/CT"
                : opts.radius
                  ? ({ max: "MIP", min: "MinIP", mean: "AIP" }[
                      opts.projection!
                    ] || "") +
                    " " +
                    (Math.max(0, index - opts.radius) + 1) +
                    "–" +
                    Math.min(meta.dims[a], index + opts.radius + 1)
                  : opts.hot
                    ? "PET"
                    : tr("윤곽 강조")}
            </strong>
          )}
        <span>
          {volume
            ? Math.round(camera[0]) + "° / " + Math.round(camera[1]) + "°"
            : index + 1 + " / " + meta.dims[a]}
        </span>
        <Button variant="ghost" data-native-control
          title={tr("원본 해상도 PNG 저장 (주석 제외)")}
          ref={exportButton}
          onClick={exportImage}
        >
          <Camera />
        </Button>
        {meta.stack && (
          <Button variant="ghost" data-native-control
            title={solo ? tr("분할 보기") : tr("화면 확대")}
            onClick={() => toggle(plane)}
          >
            {solo ? <Minimize /> : <Expand />}
          </Button>
        )}
      </div>
      <div
        className="iv-space"
        onPointerDown={down}
        onPointerMove={motion}
        onPointerUp={up}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
          setPoints([]);
        }}
        onWheel={(e) => {
          if (volume || tool === "zoom")
            setZoom((z) => clamp(z * Math.exp(-e.deltaY / 650), 10, 0.25));
          else onSlice(index + Math.sign(e.deltaY));
        }}
        onDoubleClick={() => {
          setMove([0, 0]);
          setZoom(1);
        }}
      >
        <div
          className="iv-image"
          style={{
            aspectRatio: ratio,
            width:
              rot % 180
                ? "min(96cqh, " + 96 * ratio + "cqw)"
                : "min(96cqw, " + 96 * ratio + "cqh)",
            transform:
              "translate(" +
              move[0] +
              "px," +
              move[1] +
              "px) rotate(" +
              rot +
              "deg) scale(" +
              zoom * mx +
              "," +
              zoom * my +
              ")",
          }}
        >
          <canvas
            ref={canvas}
            data-projection={volume ? "true" : undefined}
            aria-label={codes[plane] + tr(" 영상")}
          />
          <svg
            ref={svg}
            viewBox={"0 0 " + w + " " + h}
            preserveAspectRatio="none"
          >
            {!volume && tool === "cross" && (
              <path
                stroke="#42d6c6"
                strokeOpacity=".7"
                strokeWidth={scale}
                d={
                  "M" +
                  (position[u] + 0.5) +
                  " 0v" +
                  h +
                  " M0 " +
                  crossY +
                  "h" +
                  w
                }
              />
            )}
            {!opts.radius &&
              plane === "axial" &&
              findings
                .filter((f) => inFrame(f, index))
                .map((f) => <Outline item={f} key={f.id} width={w} />)}
            {!opts.radius &&
              marks
                .filter(
                  (m) =>
                    m.plane === plane && (m.index === index || m.index === -1),
                )
                .map(overlay)}
            {!!points.length && overlay(mark(points), -1)}
          </svg>
        </div>
        {!volume &&
          ["top", "right", "bottom", "left"].map((k, i) => (
            <small key={k} className={"iv-" + k}>
              {edge[(i + 4 - rot / 90) % 4]}
            </small>
          ))}
      </div>
      <div className="iv-pane-bottom">
        <span>{Math.round(zoom * 100)}%</span>
        {volume ? (
          <span>{tr("드래그 회전 · 휠 확대")}</span>
        ) : (
          <input
            type="range"
            aria-label={label + tr(" 위치")}
            min={1}
            max={meta.dims[a]}
            value={index + 1}
            onChange={(e) => onSlice(+e.target.value - 1)}
          />
        )}
        <span>{volume ? size + "²" : w + " × " + h}</span>
      </div>
    </section>
  );
}

export default memo(Viewport);
