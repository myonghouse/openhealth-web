import { Button } from "@/components/ui/button";
import { imagePoint } from "@openhealth/imaging/dicom";
import { tr, useLocale } from "@/i18n";
import { timestamp } from "../workstation/useCine";
import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { type Engine, type Point, type Series, clamp } from "../engine";
import { useRender } from "../useRender";
import {
  bounds,
  caption,
  inFrame,
  region,
  tint,
  valid,
  type Finding,
  type Filters,
  type Shape,
} from "./findings";

export type Draw = Shape | "edit" | "pan";
type View = {
  engine: Engine;
  series: number;
  meta: Series;
  index: number;
  filters: Filters;
  selected?: Finding;
  fail: (error: string) => void;
};
const Frame = memo(function Frame({
  engine,
  series,
  meta,
  index,
  filters,
  selected,
  fail,
  small = false,
}: View & { small?: boolean }) {
  useLocale();
  const [w, h] = meta.dims;
  const tw = small ? Math.min(w, 140) : w,
    th = Math.max(1, Math.floor((h * tw) / w));
  const json = JSON.stringify({
    op: "review",
    series,
    index,
    size: small ? tw : 0,
    center: filters.center,
    width: filters.width,
    mode: filters.heat,
    voi: filters.voi,
    ...(filters.heat !== "off"
      ? { opacity: filters.opacity, region: region(selected) }
      : {}),
    ...(filters.heat === "band"
      ? { threshold: selected?.low, upper: selected?.high }
      : {}),
  });
  const canvas = useRender(engine, json, tw, th, fail);
  return (
    <canvas
      ref={canvas}
      aria-label={(small ? tr("연속 영상 ") : tr("검토 영상 ")) + (index + 1)}
    />
  );
});

export function Outline({
  item,
  active = false,
  handles = false,
  width,
}: {
  item: Finding;
  active?: boolean;
  handles?: boolean;
  width: number;
}) {
  const [x, y, r, b] = bounds(item.points),
    color = tint(item);
  const scale = width / 520;
  const style = {
    fill: color,
    fillOpacity: 0.045,
    stroke: color,
    strokeWidth: active ? 2 : 1.4,
    vectorEffect: "non-scaling-stroke",
    strokeDasharray: active ? "" : "5 3",
  };
  return (
    <g data-finding={item.id} className="rv-shape">
      {item.shape === "polygon" ? (
        <polygon points={item.points.join(" ")} {...style} />
      ) : item.shape === "ellipse" ? (
        <ellipse
          cx={(r + x) / 2}
          cy={(b + y) / 2}
          rx={(r - x) / 2}
          ry={(b - y) / 2}
          {...style}
        />
      ) : (
        <rect x={x} y={y} width={r - x} height={b - y} {...style} />
      )}
      {item.label && (
        <text
          x={x}
          y={Math.max(14 * scale, y - 7 * scale)}
          fontSize={13 * scale}
          fill={color}
          stroke="#10161d"
          strokeWidth={3 * scale}
          paintOrder="stroke"
        >
          {item.label.slice(0, 30)}
        </text>
      )}
      {handles &&
        item.points.map(([a, b], i) => (
          <circle
            key={i}
            data-grip={i}
            cx={a}
            cy={b}
            r={(item.shape === "polygon" ? 3.5 : 6) * scale}
            stroke="#10161d"
            strokeWidth={scale}
            fill={color}
          />
        ))}
    </g>
  );
}
type Props = View & {
  title: string;
  current: boolean;
  items: Finding[];
  tool: Draw;
  seek: (n: number) => void;
  activate: (item?: Finding) => void;
  change: (item: Finding) => void;
  create: (shape: Shape, pts: Point[]) => void;
};
type Gesture = {
  pointerId: number;
  index: number;
  series: number;
  start: Point;
  original?: Finding;
  grip: number;
  pan?: Point;
  shape?: Shape;
};
export function Frames(props: Props) {
  const { title, index, meta, selected, items, tool, seek, activate, current } =
    props;
  const [w, h, depth] = meta.dims,
    ratio = (w * meta.spacing[0]) / (h * meta.spacing[1]);
  const svg = useRef<SVGSVGElement>(null),
    drag = useRef<Gesture | null>(null);
  const [preview, draw] = useState<Finding>(),
    [zoom, setZoom] = useState(1),
    [pan, setPan] = useState<Point>([0, 0]);
  function cancel(pointerId?: number) {
    const gesture = drag.current;
    if (!gesture || (pointerId != null && pointerId !== gesture.pointerId))
      return;
    drag.current = null;
    draw(undefined);
    if (svg.current?.hasPointerCapture(gesture.pointerId))
      svg.current.releasePointerCapture(gesture.pointerId);
  }
  useLayoutEffect(() => () => cancel(), [props.series, index, tool]);
  const frame = {
    engine: props.engine,
    series: props.series,
    meta,
    index,
    filters: props.filters,
    selected,
    fail: props.fail,
  };
  const onFrame = items.filter((f) => inFrame(f, index));
  const count = Math.min(depth, 7),
    first = clamp(index - 3, depth - count);
  function point(e: PointerEvent): Point {
    return imagePoint(svg.current!, e, w, h, "contour");
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    const rendered =
      svg.current?.parentElement?.querySelector("canvas")?.dataset.rendered;
    if (!rendered) return;
    const pixels = JSON.parse(rendered);
    if (pixels.index !== index || pixels.series !== props.series) return;
    const identity = { pointerId: e.pointerId, series: props.series, index };
    const node = e.target as SVGElement;
    const id = node.closest("[data-finding]")?.getAttribute("data-finding");
    const f = onFrame.find((v) => v.id === id);
    e.currentTarget.setPointerCapture(e.pointerId);
    activate(f ?? selected);
    if (tool === "pan") {
      drag.current = {
        ...identity,
        start: [e.clientX, e.clientY],
        grip: -1,
        pan,
      };
      return;
    }
    const start = point(e);
    if (tool === "edit") {
      if (f)
        drag.current = {
          ...identity,
          start,
          original: f,
          grip: Number(node.getAttribute("data-grip") ?? -1),
        };
      return;
    }
    drag.current = { ...identity, start, grip: -1, shape: tool };
    draw({
      id: "draft",
      reference: meta.reference,
      shape: tool,
      first: index,
      last: index,
      anchor: index,
      points: [start, start],
      label: "",
      status: "검토 필요",
      low: 0,
      high: 0,
      track: "",
      note: "",
    });
  }
  function move(e: PointerEvent) {
    const g = drag.current;
    if (!g || !e.isPrimary || g.pointerId !== e.pointerId) return;
    if (g.pan) {
      setPan([
        g.pan[0] + e.clientX - g.start[0],
        g.pan[1] + e.clientY - g.start[1],
      ]);
      return;
    }
    const p = point(e);
    if (g.original) {
      const f = g.original;
      const [l, t, r, b] = bounds(f.points);
      const dx = clamp(p[0] - g.start[0], w - r, -l),
        dy = clamp(p[1] - g.start[1], h - b, -t);
      const points = f.points.map(([x, y], i): Point =>
        g.grip < 0 ? [x + dx, y + dy] : g.grip === i ? p : [x, y],
      );
      draw({ ...f, points });
    } else
      draw((prev) => {
        if (!prev) return prev;
        let points: Point[] = [g.start, p];
        if (g.shape === "polygon") {
          const last = prev.points.at(-1)!;
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) < w / 180) return prev;
          if (prev.points.length === 2 && prev.points[0] === prev.points[1])
            return { ...prev, points: [g.start, p] };
          points =
            prev.points.length < 256
              ? [...prev.points, p]
              : [...prev.points.filter((_, i) => i % 2 === 0), p];
        }
        return { ...prev, points };
      });
  }
  function end(e: PointerEvent) {
    if (!e.isPrimary) return;
    const g = drag.current;
    if (!g || g.pointerId !== e.pointerId) return;
    cancel(e.pointerId);
    if (
      g.series !== props.series ||
      g.index !== index ||
      g.pan ||
      !preview ||
      !valid(preview.points, preview.shape)
    )
      return;
    if (g.original) props.change(preview);
    else props.create(preview.shape, preview.points);
  }
  return (
    <section
      className={"rv-pane" + (current ? " rv-chosen" : "")}
      onPointerDownCapture={() => {
        if (!current) activate(selected);
      }}
    >
      <div className="rv-line">
        <strong>{title}</strong>
        <b>{caption(meta)}</b>
        <span>
          {index + 1} / {depth}
        </span>
      </div>
      <div
        className="rv-stage"
        onWheel={(e) => {
          if (!drag.current) seek(index + Math.sign(e.deltaY));
        }}
      >
        <div
          className="rv-image"
          style={{
            aspectRatio: ratio,
            width: "min(98cqw, " + 98 * ratio + "cqh)",
            transform:
              "translate(" +
              pan[0] +
              "px," +
              pan[1] +
              "px) scale(" +
              zoom +
              ")",
          }}
        >
          <Frame {...frame} />
          <svg
            viewBox={"0 0 " + w + " " + h}
            aria-label={title + tr(" 영역 편집")}
            ref={svg}
            preserveAspectRatio="none"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={(e) => cancel(e.pointerId)}
            onLostPointerCapture={(e) => cancel(e.pointerId)}
          >
            {onFrame.map(
              (f) =>
                f.id !== preview?.id && (
                  <Outline
                    key={f.id}
                    item={f}
                    active={f.id === selected?.id}
                    handles={
                      current && tool === "edit" && f.id === selected?.id
                    }
                    width={w}
                  />
                ),
            )}
            {preview && <Outline item={preview} width={w} active />}
          </svg>
        </div>
        <div className="rv-zoom">
          <Button variant="ghost" data-native-control
            title={tr("축소")}
            onClick={() => setZoom(Math.max(0.5, zoom / 1.3))}
          >
            <ZoomOut />
          </Button>
          <Button variant="ghost" data-native-control
            title={tr("배율 초기화")}
            onClick={() => {
              setZoom(1);
              setPan([0, 0]);
            }}
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button variant="ghost" data-native-control
            title={tr("확대")}
            onClick={() => setZoom(Math.min(12, zoom * 1.3))}
          >
            <ZoomIn />
          </Button>
        </div>
      </div>
      <div className="rv-scroll">
        <Button variant="ghost" data-native-control
          title={title + tr(" 이전")}
          disabled={!index}
          onClick={() => seek(index - 1)}
        >
          <ChevronLeft />
        </Button>
        <input
          aria-label={title + tr(" 위치")}
          type="range"
          min={1}
          max={depth}
          value={index + 1}
          onChange={(e) => seek(+e.target.value - 1)}
        />
        <Button variant="ghost" data-native-control
          title={title + tr(" 다음")}
          disabled={index === depth - 1}
          onClick={() => seek(index + 1)}
        >
          <ChevronRight />
        </Button>
        {meta.cine && timestamp(meta, index) != null && (
          <span>{(timestamp(meta, index)! / 1000).toFixed(2)}s</span>
        )}
      </div>
      <div className="rv-strip">
        {Array.from({ length: count }, (_, k) => first + k).map((i) => (
          <Button variant="ghost" data-native-control
            key={i}
            title={title + " " + (i + 1)}
            aria-pressed={index === i}
            className={items.some((f) => inFrame(f, i)) ? "rv-flag" : ""}
            onClick={() => seek(i)}
          >
            <div
              style={{
                aspectRatio: ratio,
                width: "min(100cqw, " + 100 * ratio + "cqh)",
              }}
            >
              <Frame {...frame} index={i} small />
            </div>
            <span>{i + 1}</span>
          </Button>
        ))}
      </div>
    </section>
  );
}
