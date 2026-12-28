import { Button } from "@/components/ui/button";
import { RangeControl } from "@/imaging/RangeControl";
import { tr } from "@/i18n";
import { interval } from "../workstation/useCine";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Circle,
  Square,
  MousePointer2,
  Move,
  Pencil,
  FilePlus,
  Undo2,
  Redo2,
  Download,
  Upload,
  Link2,
  Play,
  Pause,
} from "lucide-react";
import Archive from "../Archive";
import {
  clamp,
  save,
  type Catalog,
  type Engine,
  type Options,
  type Point,
} from "../engine";
import { Frames, type Draw } from "./Frames";
import Inspector, { SignalPlot, useProfile } from "./Inspector";
import {
  caption,
  inFrame,
  key,
  matches,
  middle,
  restore,
  tint,
  unit,
  type Finding,
  type Ledger,
  type Heat,
  type Shape,
} from "./findings";
import "./review.css";
const tools = [
  ["ellipse", "타원", Circle],
  ["rect", "사각형", Square],
  ["polygon", "자유 윤곽", Pencil],
  ["edit", "선택·수정", MousePointer2],
  ["pan", "이동", Move],
] as const;
const modes = {
  off: "원본",
  signal: "신호 강도",
  deviation: "평균 편차",
  band: "범위 강조",
};
export type ReviewProps = {
  series: number;
  catalog: Catalog;
  engine: Engine;
  ledger: Ledger;
  fail: (e: string) => void;
  append: (catalog: Catalog) => void;
};
type Props = ReviewProps & {
  start: number;
  options: Options;
  back: (i: number) => void;
};
export default function Review({
  series,
  catalog,
  engine,
  ledger,
  fail,
  append,
  start,
  options,
  back,
}: Props) {
  const all = catalog.series,
    main = all[series],
    { list, commit, edit } = ledger;
  const choices = all
    .map((meta, id) => ({ id, meta }))
    .filter(({ meta }) => matches(main, meta))
    .sort((a, b) => b.meta.date.localeCompare(a.meta.date));
  const [prior, compare] = useState(-1),
    [active, activate] = useState(series);
  const [bySeries, setIndices] = useState<Record<number, number>>({
    [series]: start,
  });
  const [picked, pick] = useState<Record<number, string>>(() => {
    const initial = [...list]
      .reverse()
      .find((f) => f.reference === main.reference && inFrame(f, start));
    return initial ? { [series]: initial.id } : {};
  });
  const [tool, setTool] = useState<Draw>(picked[series] ? "edit" : "ellipse"),
    [heat, setHeat] = useState<Heat>("off"),
    [opacity, setOpacity] = useState(70);
  const [sync, setSync] = useState<[number, number] | null>(null),
    [playing, play] = useState(false);
  const [message, notify] = useState("");
  const [adding, add] = useState(false);
  const panes = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null),
    json = useRef<HTMLInputElement>(null);
  const meta = all[active],
    otherId = active === series ? prior : series;
  const index = (id: number) => bySeries[id] ?? middle(all[id]);
  const findings = (id: number) =>
    list.filter((f) => f.reference === all[id]?.reference);
  const selected = (id: number) =>
    findings(id).find((f) => f.id === picked[id]);
  const item = selected(active),
    other = selected(otherId);
  const linked = !!item && !!other && item.track === other.track;
  const referenceIndex = index(series);
  const change = useCallback(
    (id: number, n: number) => {
      setIndices((prev) => {
        const z = clamp(n, all[id].dims[2] - 1);
        const next = { ...prev, [id]: z };
        if (sync && prior >= 0) {
          const target = id === series ? prior : series;
          const sourceSlot = id === series ? 0 : 1;
          const spacing = (k: number) => (all[k].stack ? all[k].spacing[2] : 1);
          const ratio =
            all[id].stack && all[target].stack
              ? spacing(id) / spacing(target)
              : 1;
          next[target] = clamp(
            sync[1 - sourceSlot] + Math.round((z - sync[sourceSlot]) * ratio),
            all[target].dims[2] - 1,
          );
        }
        return next;
      });
    },
    [all, series, prior, sync],
  );
  const select = (id: number, f?: Finding, jump = false) => {
    play(false);
    activate(id);
    if (!f) return;
    pick((p) => ({ ...p, [id]: f.id }));
    if (jump) {
      change(id, f.anchor);
      setTool("edit");
    }
  };
  function showComparison(id: number) {
    compare(id);
    activate(series);
    setSync(null);
    play(false);
    if (id >= 0) {
      const match = findings(id).find(
        (f) => f.track === selected(series)?.track,
      );
      if (match) {
        pick((p) => ({ ...p, [id]: match.id }));
        setIndices((p) => ({ ...p, [id]: match.anchor }));
      }
    }
  }
  const current = index(active);
  const seek = (n: number) => change(active, n);
  useEffect(() => {
    if (!playing) return;
    const handle = setInterval(
      () => {
        // On slower devices let the worker finish before requesting another frame.
        if (
          !panes.current?.querySelector(".rv-image canvas:not([data-rendered])")
        )
          change(active, (current + 1) % meta.dims[2]);
      },
      Math.max(1000 / 30, interval(meta, current, 0)),
    );
    return () => clearInterval(handle);
  }, [playing, current, active, meta, change]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).matches("button,input,select,textarea") ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown")
        change(active, current + 1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
        change(active, current - 1);
      else if (e.key === "Escape") setTool("edit");
      else if (e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (e.shiftKey) ledger.redo?.();
        else ledger.undo?.();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [ledger, current, change, active]);
  function create(id: number, shape: Shape, points: Point[]) {
    const s = all[id],
      z = index(id);
    const finding: Finding = {
      id: key(),
      reference: s.reference,
      track: key(),
      shape,
      points,
      first: z,
      last: z,
      anchor: z,
      label: tr("관심 영역 ") + (findings(id).length + 1),
      note: "",
      status: "검토 필요",
      low: s.color ? 0 : Math.floor(s.window[0] - s.window[1] / 2),
      high: s.color ? 255 : Math.ceil(s.window[0] + s.window[1] / 2),
    };
    commit([...list, finding]);
    select(id, finding);
    setTool("edit");
  }
  function toggleLink() {
    if (!item || !other) return;
    if (linked) {
      edit({ ...item, track: key() });
      return;
    }
    const a = list.filter((f) => f.track === item.track),
      b = list.filter((f) => f.track === other.track);
    if (a.some((f) => b.some((g) => g.reference === f.reference))) {
      notify(
        tr(
          "이미 같은 검사에 연결한 표시가 있습니다. 기존 연결을 먼저 해제하세요.",
        ),
      );
      return;
    }
    commit(
      list.map((f) =>
        f.track === other.track ? { ...f, track: item.track } : f,
      ),
    );
  }
  async function load(files: File[], remote?: string[][]) {
    if (!files.length || adding) return;
    add(true);
    play(false);
    notify(tr("검사 추가 중…"));
    try {
      const next = await engine.request<Catalog>(
        { op: "history_commit", remote },
        files,
        (n) => notify(n + " / " + files.length),
      );
      append(next);
      const id = next.series.findIndex(
        (s, i) => i >= all.length && matches(main, s),
      );
      if (id >= 0) {
        compare(id);
        setSync(null);
        activate(series);
        notify(
          tr("검사가 추가되었습니다. 같은 부위인지 확인한 뒤 연결하세요."),
        );
      } else
        notify(
          tr(
            "검사 목록에 추가했습니다. 환자 식별 정보가 없거나 다르면 나란히 비교할 수 없습니다.",
          ),
        );
    } catch (e) {
      notify("");
      fail(String(e));
    } finally {
      add(false);
    }
  }
  function exportFile() {
    if (
      list.some((f) => !all.find((s) => s.reference === f.reference)?.portable)
    ) {
      notify(
        tr("검사 또는 인스턴스 UID가 없는 영상의 표시는 저장할 수 없습니다."),
      );
      return;
    }
    save(
      new Blob(
        [JSON.stringify({ format: "openhealth-roi-v1", findings: list })],
        { type: "application/json" },
      ),
      "findings.json",
    );
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw Error();
      const entries = restore(await file.text(), catalog);
      if (!entries.length) throw Error();
      if (
        list.length &&
        !confirm(
          tr(
            "현재 표시 전체를 파일의 표시로 교체할까요? 실행 취소할 수 있습니다.",
          ),
        )
      )
        return;
      commit(entries);
      pick({});
      notify(entries.length + tr("개 표시를 불러왔습니다."));
    } catch {
      notify(
        tr(
          "표시 파일과 일치하는 검사를 모두 열었는지, 파일 형식이 올바른지 확인하세요.",
        ),
      );
    }
  }
  const paired = prior >= 0;
  const stats = useProfile(engine, otherId, linked ? other : undefined).profile;
  const track = item
    ? list
        .filter((f) => f.track === item.track)
        .map((f) => ({
          f,
          id: all.findIndex((s) => s.reference === f.reference),
        }))
        .filter((x) => x.id >= 0)
        .sort((a, b) => all[b.id].date.localeCompare(all[a.id].date))
    : [];
  const strip = (id: number, title: string) => {
    const s = all[id],
      z = index(id),
      highlight = selected(id);
    const [center, width] =
      id === series ? [options.center, options.width] : s.window;
    return (
      <Frames
        key={id}
        {...{ title, engine, tool, fail }}
        series={id}
        meta={s}
        current={id === active}
        index={z}
        items={findings(id)}
        selected={highlight}
        filters={{
          heat,
          opacity: opacity / 100,
          center,
          width,
          voi: id === series ? options.voi : undefined,
        }}
        change={edit}
        create={(shape, points) => create(id, shape, points)}
        seek={(n) => {
          play(false);
          change(id, n);
        }}
        activate={(f) => select(id, f)}
      />
    );
  };
  return (
    <div className="rv">
      <div className="rv-tools">
        <Button variant="ghost" data-native-control onClick={() => back(referenceIndex)} disabled={adding}>
          <ArrowLeft />
          {tr("뷰어")}
        </Button>
        <div>
          {tools.map(([t, label, Icon]) => (
            <Button variant="ghost" data-native-control
              key={t}
              title={tr(label)}
              aria-label={tr(label)}
              aria-pressed={t === tool}
              onClick={() => {
                play(false);
                setTool(t);
              }}
            >
              <Icon />
              <span>{tr(label)}</span>
            </Button>
          ))}
        </div>
        <div>
          <Button variant="ghost" data-native-control
            title={tr("편집 취소")}
            disabled={!ledger.undo}
            onClick={ledger.undo}
          >
            <Undo2 />
          </Button>
          <Button variant="ghost" data-native-control
            title={tr("다시 실행")}
            disabled={!ledger.redo}
            onClick={ledger.redo}
          >
            <Redo2 />
          </Button>
        </div>
        <div>
          <Button variant="ghost" data-native-control
            title={tr("표시 JSON 저장")}
            disabled={!list.length}
            onClick={exportFile}
          >
            <Download />
            {tr("표시 저장")}
          </Button>
          <Button variant="ghost" data-native-control
            title={tr("표시 JSON 불러오기")}
            onClick={() => json.current?.click()}
          >
            <Upload />
            {tr("불러오기")}
          </Button>
        </div>
        <input
          hidden
          ref={json}
          type="file"
          accept=".json"
          aria-label={tr("표시 파일")}
          onChange={(e) => {
            void importFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <div className="rv-content">
        <div className="rv-work">
          <div className="rv-toolbar">
            <select
              aria-label={tr("비교 검사")}
              value={prior}
              onChange={(e) => showComparison(+e.target.value)}
            >
              <option value={-1}>
                {tr("비교 검사 선택 (")}
                {choices.length})
              </option>
              {choices.map(({ id, meta }) => (
                <option key={id} value={id}>
                  {caption(meta)} · {meta.dims[2]}
                  {tr("장")}
                </option>
              ))}
            </select>
            <Button variant="ghost" data-native-control disabled={adding} onClick={() => input.current?.click()}>
              <FilePlus />
              {tr("검사 추가")}
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              aria-label={tr("비교 검사 파일")}
              onChange={(e) => {
                void load(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <Archive open={load} files={[]} append />
            {paired && (
              <Button variant="ghost" data-native-control
                aria-pressed={!!sync}
                onClick={() =>
                  setSync(sync ? null : [index(series), index(prior)])
                }
              >
                <Link2 />
                {sync ? tr("연동 해제") : tr("현재 위치 연동")}
              </Button>
            )}
            <Button variant="ghost" data-native-control
              title={playing ? tr("일시 정지") : tr("연속 재생")}
              disabled={meta.dims[2] === 1}
              onClick={() => play(!playing)}
            >
              {playing ? <Pause /> : <Play />}
            </Button>
          </div>
          {message && (
            <div role="status" className="rv-message">
              {message}
              <Button variant="ghost" data-native-control onClick={() => notify("")}>{tr("닫기")}</Button>
            </div>
          )}
          <div ref={panes} className={"rv-pair" + (paired ? " rv-two" : "")}>
            {strip(series, tr("기준 검사"))}
            {paired && strip(prior, tr("비교 검사"))}
          </div>
          <div className="rv-status">
            {paired
              ? sync
                ? tr("수동 기준점에서 상대 이동 · 자동 영상 정합 아님")
                : tr(
                    "두 검사에서 같은 부위를 직접 찾고 현재 위치를 연동하세요.",
                  )
              : tool === "edit"
                ? tr("윤곽을 끌어 이동하고 꼭짓점으로 수정하세요.")
                : tr("영상 위를 드래그해 영역을 표시하세요.")}
            <span>
              {meta.cine
                ? tr("시간 순서 프레임")
                : meta.stack
                  ? tr("간격 ") + Number(meta.spacing[2].toFixed(2)) + " mm"
                  : tr("원본 영상")}
            </span>
          </div>
        </div>
        <aside>
          <section>
            <h2>
              {tr("히트맵")}
              <em>{active === series ? tr("기준 검사") : tr("비교 검사")}</em>
            </h2>
            <div className="rv-modes">
              {Object.entries(modes).map(([id, label]) => (
                <Button variant="ghost" data-native-control
                  key={id}
                  aria-pressed={heat === id}
                  onClick={() => setHeat(id as Heat)}
                >
                  {tr(label)}
                </Button>
              ))}
            </div>
            {heat !== "off" && (
              <>
                <div className="rv-scale">
                  <i className={heat === "band" ? "band" : ""} />
                  <span>
                    {heat === "signal"
                      ? tr("창 하한 → 상한")
                      : heat === "deviation"
                        ? tr("영역 평균에서 0 → 3σ")
                        : tr("범위 안의 픽셀")}
                  </span>
                </div>
                <RangeControl
                  label={tr("불투명도")}
                  accessibleLabel={tr("히트맵 불투명도")}
                  value={opacity}
                  min={0}
                  max={100}
                  output={opacity + "%"}
                  onValueChange={setOpacity}
                />
                <p>
                  {heat === "signal"
                    ? tr("검사별 표시 창에 따른 상대 신호.")
                    : tr("선택한 영역과 단면 범위 안에서만 표시합니다.")}{" "}
                  {tr("질병 확률이 아닙니다.")}
                </p>
              </>
            )}
          </section>
          <section>
            <h2>
              {tr("관심 영역")}
              <em>
                {findings(active).length}
                {tr("개")}
              </em>
            </h2>
            {!findings(active).length && (
              <p>
                {tr("의심 부위를 타원, 사각형 또는 자유 윤곽으로 표시하세요.")}
              </p>
            )}
            {findings(active).map((f) => (
              <Button variant="ghost" data-native-control
                key={f.id}
                className="rv-item"
                aria-pressed={item?.id === f.id}
                onClick={() => select(active, f, true)}
              >
                <i style={{ background: tint(f) }} />
                {f.label}
                <span>
                  {f.first + 1}–{f.last + 1}
                </span>
              </Button>
            ))}
            {item && !inFrame(item, current) && (
              <p>{tr("선택한 표시의 단면 범위를 벗어났습니다.")}</p>
            )}
            {item && paired && !other && (
              <p>
                {tr(
                  "다른 검사에서도 영역을 선택하거나 그리면 두 표시를 연결할 수 있습니다.",
                )}
              </p>
            )}
          </section>
          {item && (
            <Inspector
              key={item.id}
              {...{ engine, item, meta, other, linked, fail, seek, edit }}
              series={active}
              index={current}
              link={toggleLink}
              remove={() => commit(list.filter((f) => f.id !== item.id))}
            />
          )}
          {track.length > 1 && (
            <section>
              <h2>
                {tr("추적 이력")}
                <em>
                  {track.length}
                  {tr("회")}
                </em>
              </h2>
              {track.map(({ f, id }) => (
                <Button variant="ghost" data-native-control
                  className="rv-item"
                  key={f.id}
                  onClick={() => {
                    if (id !== series && id !== prior) {
                      showComparison(id);
                      setIndices((p) => ({ ...p, [id]: f.anchor }));
                      select(id, f);
                      setTool("edit");
                    } else select(id, f, true);
                  }}
                >
                  {all[id].date || tr("날짜 미상")} · {f.label}
                  <span>{f.anchor + 1}</span>
                </Button>
              ))}
              {linked && stats && (
                <>
                  <p>
                    {all[otherId].date || tr("다른 검사")} {tr("· 표시 면적")}{" "}
                    {stats.area == null
                      ? stats.count + " px"
                      : stats.area.toFixed(1) + " mm²"}{" "}
                    · {unit(all[otherId])}
                  </p>
                  <SignalPlot
                    profile={stats}
                    meta={all[otherId]}
                    index={index(otherId)}
                    seek={(n) => {
                      play(false);
                      change(otherId, n);
                    }}
                  />
                  <p>
                    {tr(
                      "수동 연결 · 그래프의 세로축은 검사별 신호 범위입니다.",
                    )}
                  </p>
                </>
              )}
            </section>
          )}
          {!choices.length && (
            <section>
              <p>
                {tr(
                  "환자 ID가 있고 ID와 발급기관 값이 같은 검사만 비교할 수 있습니다.",
                )}
              </p>
            </section>
          )}
          {paired && (
            <section>
              <p>
                {tr(
                  "두 검사 모두 발급기관이 비어 있어도 ID가 같으면 목록에 표시됩니다. 동일 환자인지 확인하세요. 검사별 촬영 조건과 신호 단위가 다를 수 있습니다. 히트맵을 직접 빼거나 자동 정합하지 않습니다.",
                )}
              </p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
