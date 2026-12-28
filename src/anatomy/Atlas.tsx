import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { RangeControl } from "@/imaging/RangeControl";
import { Link } from "@tanstack/react-router";
import { Account } from "@/auth/Access";
import { tr } from "@/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bone,
  Camera,
  Focus,
  RefreshCw,
  Search,
  Box,
} from "lucide-react";
import { Engine, clamp, save } from "../imaging/engine";
import {
  createStructureSelector,
  setLayerOpacity,
  focus,
  hide,
  initial,
  palette,
  renderer,
  type Part,
  type View,
} from "@openhealth/imaging/anatomy";
import { StructureList } from "./StructureList";
const model = import.meta.env.BASE_URL + "atlas/z-anatomy-musculoskeletal.glb";
import "../imaging/viewer.css";
import "./atlas.css";
const layers = ["골격", "근육", "연골", "힘줄·인대 등", "미분류", "근막"];
const presets = ["전체", "Skeleton", "Muscle"];
export default function Atlas() {
  const canvas = useRef<HTMLCanvasElement>(null),
    scene = useRef<ReturnType<typeof renderer> | null>(null);
  const [parts, setParts] = useState<Part[]>([]),
    [error, setError] = useState(""),
    [query, search] = useState("");
  const [view, set] = useState(initial),
    [size, resize] = useState(0),
    [mode, setMode] = useState(0);
  const [generation, reload] = useState(0);
  const patch = (next: Partial<View>) => set((v) => ({ ...v, ...next }));
  const drag = useRef<{
    x: number;
    y: number;
    moved: boolean;
    pan: boolean;
  } | null>(null);
  useEffect(() => {
    const worker = new Engine(),
      controller = new AbortController(),
      c = canvas.current!;
    function lost(event: Event) {
      event.preventDefault();
      setError(tr("그래픽 연결이 끊겼습니다. 복구를 기다리는 중입니다."));
      setParts([]);
      scene.current = null;
    }
    function restored() {
      setError("");
      reload((n) => n + 1);
    }
    c.addEventListener("webglcontextlost", lost);
    c.addEventListener("webglcontextrestored", restored);
    const observer = new ResizeObserver(() => {
      const width = Math.round(c.clientWidth * Math.min(1.5, devicePixelRatio));
      const height = Math.round(
        c.clientHeight * Math.min(1.5, devicePixelRatio),
      );
      if (!width || !height || (c.width === width && c.height === height))
        return;
      c.width = width;
      c.height = height;
      resize((s) => s + 1);
    });
    observer.observe(c);
    (async () => {
      const response = await fetch(model, { signal: controller.signal });
      if (!response.ok) throw Error(tr("모델 파일 오류"));
      const buf = await worker.request<Uint8Array>(
        { op: "anatomy" },
        undefined,
        undefined,
        new Uint8Array(await response.arrayBuffer()),
      );
      if (controller.signal.aborted) return;
      scene.current = renderer(c, buf);
      setParts(scene.current.parts);
    })()
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error && e.message === "webgl"
              ? tr("WebGL 2를 사용할 수 없습니다.")
              : e instanceof Error && e.message === "shader"
                ? tr("3D 셰이더 연결 실패")
                : e instanceof Error && e.message === "picking"
                  ? tr("선택 버퍼 생성 실패")
                  : tr("모델 파일 오류"),
          );
      })
      .finally(() => worker.close());
    return () => {
      c.removeEventListener("webglcontextlost", lost);
      c.removeEventListener("webglcontextrestored", restored);
      observer.disconnect();
      controller.abort();
      worker.close();
      scene.current?.dispose();
      scene.current = null;
    };
  }, [generation]);
  const pending = useRef<number | null>(null);
  const latest = useRef(view);
  useEffect(() => {
    latest.current = view;
    if (pending.current == null)
      pending.current = requestAnimationFrame(() => {
        pending.current = null;
        scene.current?.draw(latest.current);
      });
  }, [parts, size, view]);
  useEffect(
    () => () => {
      if (pending.current != null) cancelAnimationFrame(pending.current);
      pending.current = null;
    },
    [],
  );
  const selectStructures = useMemo(createStructureSelector, []);
  const nodes = selectStructures(parts, view.opacity);
  const selected = nodes.find((p) => p.node === view.selected);
  const visible = useMemo(
    () =>
      nodes.filter(
        (p) =>
          !view.hidden.includes(p.node) &&
          (!view.solo || view.selected === p.node),
      ),
    [nodes, view.hidden, view.solo, view.selected],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? nodes.filter((p) => p.name.toLowerCase().includes(q)) : nodes;
  }, [nodes, query]);
  function chooseMode(i: number) {
    setMode(i);
    search("");
    set({
      ...initial,
      opacity:
        i === 0
          ? initial.opacity
          : i === 1
            ? [100, 0, 100, 0, 0, 0]
            : [0, 100, 0, 100, 0, 0],
      solo: false,
      hidden: [],
      selected: -1,
      activation: 0,
    });
  }
  function opacity(i: number, value: number) {
    set((v) => setLayerOpacity(v, parts, i, value));
    setMode(-1);
  }
  return (
    <main className="iv atlas">
      <header>
        <Link to="/imaging" aria-label={"OpenHealth · " + tr("의료 영상")}>
          <ArrowLeft />
          <Bone />
          OpenHealth
        </Link>
        <span>{tr("3D 해부학")}</span>
        <Account />
        <div className="iv-header-actions">
          <Button variant="ghost" data-native-control
            title={tr("PNG 저장")}
            disabled={!parts.length}
            onClick={() => {
              scene.current?.draw(view);
              canvas.current?.toBlob((b) => b && save(b, "atlas.png"));
            }}
          >
            <Camera />
            PNG
          </Button>
          <Button variant="ghost" data-native-control
            title={tr("초기화")}
            onClick={() => {
              set(initial);
              setMode(0);
              search("");
            }}
          >
            <RefreshCw />
            {tr("초기화")}
          </Button>
        </div>
      </header>
      <div className="iv-toolbar">
        <nav>
          {presets.map((p, i) => (
            <Button variant="ghost" data-native-control
              key={i}
              aria-pressed={mode === i}
              onClick={() => chooseMode(i)}
            >
              {tr(p)}
            </Button>
          ))}
        </nav>
        <div className="iv-tools">
          {[tr("앞"), tr("뒤"), tr("좌"), tr("우"), tr("위"), tr("아래")].map(
            (name, i) => (
              <Button variant="ghost" data-native-control
                key={i}
                onClick={() =>
                  patch({
                    yaw: [0, 180, -90, 90, 0, 0][i],
                    pitch: [0, 0, 0, 0, 90, -90][i],
                  })
                }
              >
                {tr(name)}
              </Button>
            ),
          )}
        </div>
      </div>
      <div className="iv-main">
        <div className="atlas-scene">
          <canvas
            ref={canvas}
            aria-label={tr("근골격 3D 모델")}
            onWheel={(e) =>
              set((v) => ({
                ...v,
                zoom: clamp(v.zoom * Math.exp(-e.deltaY / 550), 35, 0.5),
              }))
            }
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (!e.isPrimary) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                moved: false,
                pan: e.shiftKey || e.button === 2,
              };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || !e.isPrimary) return;
              const x = e.clientX - d.x,
                y = e.clientY - d.y;
              if (!d.moved && Math.abs(x) + Math.abs(y) < 3) return;
              d.x = e.clientX;
              d.y = e.clientY;
              d.moved = true;
              const w = e.currentTarget.clientWidth,
                h = e.currentTarget.clientHeight;
              set((v) =>
                d.pan
                  ? {
                      ...v,
                      pan: [v.pan[0] + (2 * x) / w, v.pan[1] - (2 * y) / h],
                    }
                  : {
                      ...v,
                      yaw: v.yaw + 0.5 * x,
                      pitch: clamp(v.pitch + 0.5 * y, 90, -90),
                    },
              );
            }}
            onPointerCancel={() => (drag.current = null)}
            onPointerUp={(e) => {
              if (!e.isPrimary) return;
              if (
                drag.current &&
                !drag.current.pan &&
                !drag.current.moved &&
                scene.current
              ) {
                const r = e.currentTarget.getBoundingClientRect();
                const id = scene.current.draw(view, [
                  (e.clientX - r.x) / r.width,
                  (e.clientY - r.y) / r.height,
                ]);
                patch({
                  selected: id,
                  activation: 0,
                  solo: id >= 0 && view.solo,
                });
              }
              drag.current = null;
            }}
          />
          {!parts.length && (
            <div role="status">{error || tr("3D 모델 준비 중…")}</div>
          )}
          <div className="atlas-info">
            <strong>{selected?.name || tr("근골격계")}</strong>
            <p>
              {selected
                ? tr(layers[selected.layer]) + " · " + selected.material
                : visible.length + tr("개 구조 · Z-Anatomy")}
            </p>
          </div>
          <div className="atlas-zoom">
            <Button variant="ghost" data-native-control
              title={tr("축소")}
              onClick={() => patch({ zoom: Math.max(0.5, view.zoom / 1.3) })}
            >
              −
            </Button>
            <Button variant="ghost" data-native-control
              onClick={() =>
                patch({ center: initial.center, zoom: 1, pan: [0, 0] })
              }
            >
              {Math.round(view.zoom * 100)}%
            </Button>
            <Button variant="ghost" data-native-control
              title={tr("확대")}
              onClick={() => patch({ zoom: Math.min(35, view.zoom * 1.3) })}
            >
              +
            </Button>
          </div>
        </div>
        <aside>
          <section>
            <h2>
              <Box />
              {tr("레이어")}
            </h2>
            {layers.map((name, i) => (
              <label key={i} className="atlas-layer">
                <i style={{ background: palette[i] }} />
                {tr(name)}
                <input
                  type="range"
                  aria-label={tr(name) + tr(" 불투명도")}
                  value={view.opacity[i]}
                  min={0}
                  max={100}
                  onChange={(e) => opacity(i, +e.target.value)}
                />
                <span>{view.opacity[i]}%</span>
              </label>
            ))}
            <RangeControl
              label={tr("수평 절단")}
              value={view.cut}
              min={0}
              max={100}
              output={view.cut + "%"}
              onValueChange={(cut) => patch({ cut })}
            />
          </section>
          {selected && (
            <section>
              <h2>{selected.name}</h2>
              <div className="iv-actions">
                <Button variant="ghost" data-native-control onClick={() => set((v) => focus(v, selected))}>
                  <Focus />
                  {tr("초점")}
                </Button>
                <Button variant="ghost" data-native-control
                  aria-pressed={view.solo}
                  onClick={() => patch({ solo: !view.solo })}
                >
                  {tr("단독 보기")}
                </Button>
                <Button variant="ghost" data-native-control onClick={() => set((v) => hide(v, selected.node))}>
                  {tr("숨김")}
                </Button>
              </div>
              {selected.layer === 1 && (
                <RangeControl
                  label={tr("활성도 모의 표시")}
                  value={view.activation}
                  min={0}
                  max={100}
                  output={view.activation + "%"}
                  onValueChange={(activation) => patch({ activation })}
                />
              )}
            </section>
          )}
          <section>
            <h2>
              <Search />
              {tr("구조 검색")}
              <em>{filtered.length}</em>
            </h2>
            <Input data-native-control
              className="atlas-query"
              placeholder={tr("영문 이름 검색 · Biceps")}
              aria-label={tr("구조 검색")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <StructureList
              nodes={filtered}
              hidden={view.hidden}
              selected={view.selected}
              set={set}
            />
          </section>
        </aside>
      </div>
      <footer>
        <span>{tr("드래그 회전 · Shift 드래그 이동 · 클릭 선택")}</span>
        <a href={import.meta.env.BASE_URL+"atlas/NOTICE.txt"} target="_blank" rel="noreferrer">{tr("Z-Anatomy · 교육용 참조 모델")} · CC BY-SA</a>
      </footer>
    </main>
  );
}
