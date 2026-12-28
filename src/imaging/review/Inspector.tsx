import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { tr } from "@/i18n";
import { useEffect, useRef, useState } from "react";
import { Box, Download, Trash2, Link2, Unlink2 } from "lucide-react";
import { type Series, type Engine, save, messages } from "../engine";
import {
  region,
  statuses,
  tint,
  unit,
  type Finding,
  type Profile,
} from "./findings";
import { useRender } from "../useRender";

export function useProfile(engine: Engine, series: number, f?: Finding) {
  const [profile, set] = useState<Profile>(),
    [error, fail] = useState("");
  const request = f
    ? JSON.stringify({
        op: "profile",
        series,
        region: region(f),
        threshold: f.low,
        upper: f.high,
      })
    : "";
  useEffect(() => {
    let alive = true;
    set(undefined);
    fail("");
    const timer = setTimeout(() => {
      if (request)
        engine
          .request<Profile>(JSON.parse(request))
          .then((result) => {
            if (alive) set(result);
          })
          .catch((e) => {
            if (alive) fail(tr(messages[e] || messages.engine));
          });
    }, 85);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [engine, request]);
  return { profile, error };
}
export function SignalPlot({
  profile,
  meta,
  index,
  seek,
}: {
  profile: Profile;
  meta: Series;
  index: number;
  seek: (i: number) => void;
}) {
  const { frames } = profile;
  if (frames.length < 2) return null;
  const sliceName = meta.cine ? tr("프레임") : tr("단면");
  const values = frames.map((f) => f.mean),
    minimum = Math.min(...values),
    maximum = Math.max(...values);
  return (
    <>
      <div
        className="rv-plot"
        role="group"
        aria-label={sliceName + tr("별 평균 신호")}
      >
        {frames.map((f) => (
          <Button variant="ghost" data-native-control
            aria-label={
              sliceName + " " + (f.index + 1) + tr(" 평균 ") + f.mean.toFixed(1)
            }
            key={f.index}
            title={String(f.index + 1) + " · " + f.mean.toFixed(1)}
            aria-pressed={index === f.index}
            style={{
              height:
                10 +
                (86 * (f.mean - minimum)) /
                  Math.max(0.0001, maximum - minimum) +
                "%",
            }}
            onClick={() => seek(f.index)}
          />
        ))}
      </div>
      <p>
        {tr("평균 신호")} {minimum.toFixed(1)} ~ {maximum.toFixed(1)}{" "}
        {tr("· 막대 선택으로 이동")}
      </p>
    </>
  );
}

function Model({
  item,
  series,
  engine,
  fail,
}: {
  item: Finding;
  series: number;
  engine: Engine;
  fail: (e: string) => void;
}) {
  const [yaw, rotate] = useState(-25),
    [busy, setBusy] = useState(false);
  const cmd = {
    series,
    region: region(item),
    threshold: item.low,
    upper: item.high,
  };
  const canvas = useRender(
    engine,
    JSON.stringify({ ...cmd, op: "roi3d", size: 256, yaw, pitch: 16 }),
    256,
    256,
    fail,
  );
  async function exportMesh() {
    setBusy(true);
    try {
      const data = await engine.request<Uint8Array>({ ...cmd, op: "roi_stl" });
      save(
        new Blob([data.buffer as ArrayBuffer], { type: "model/stl" }),
        "region.stl",
      );
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rv-model">
      <canvas aria-label={tr("관심 영역 3D")} ref={canvas} />
      <label>
        {tr("회전")} {yaw}°
        <input
          aria-label={tr("관심 영역 회전")}
          type="range"
          min="-180"
          max="180"
          value={yaw}
          onChange={(e) => rotate(+e.target.value)}
        />
      </label>
      <div className="iv-actions">
        <Button variant="ghost" data-native-control disabled={busy} onClick={exportMesh}>
          <Download />
          {tr("영역 STL")}
        </Button>
      </div>
      <p>
        {tr(
          "같은 윤곽을 지정 단면에 적용한 뒤 신호 범위로 선택한 모형입니다. 실제 병변 경계와 다를 수 있습니다.",
        )}
      </p>
    </div>
  );
}
function TextEdit({
  item,
  edit,
  field,
}: {
  item: Finding;
  edit: (f: Finding) => void;
  field: "label" | "note";
}) {
  const [value, set] = useState(item[field]);
  useEffect(() => set(item[field]), [item, field]);
  const props = {
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      set(e.target.value),
    onBlur: () => {
      const next = value.trim() || (field === "label" ? item.label : "");
      set(next);
      if (next !== item[field]) edit({ ...item, [field]: next });
    },
  };
  return field === "label" ? (
    <Input data-native-control
      aria-label={tr("표시 이름")}
      maxLength={60}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      {...props}
    />
  ) : (
    <Textarea
      aria-label={tr("검토 메모")}
      rows={2}
      maxLength={1000}
      placeholder={tr("검토 메모")}
      {...props}
    />
  );
}
type Props = {
  item: Finding;
  other?: Finding;
  meta: Series;
  engine: Engine;
  series: number;
  index: number;
  edit: (item: Finding) => void;
  seek: (i: number) => void;
  remove: () => void;
  link: () => void;
  linked: boolean;
  fail: (e: string) => void;
};
export default function Inspector({
  item,
  other,
  meta,
  engine,
  series,
  index,
  edit,
  seek,
  remove,
  link,
  linked,
  fail,
}: Props) {
  const { profile, error } = useProfile(engine, series, item);
  const [show, model] = useState(false);
  const low = useRef<HTMLInputElement>(null),
    high = useRef<HTMLInputElement>(null);
  const d = meta.dims[2];
  const frames = profile?.frames ?? [],
    frame = frames[index - item.first];
  const sliceName = meta.cine ? tr("프레임") : tr("단면");
  function setRange() {
    const a = low.current!.valueAsNumber,
      b = high.current!.valueAsNumber;
    if (
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      a > b ||
      Math.max(Math.abs(a), Math.abs(b)) > 1e12
    ) {
      fail("range");
      return;
    }
    edit({ ...item, low: a, high: b });
  }
  return (
    <>
      <section className="rv-edit">
        <div className="rv-line">
          <i style={{ background: tint(item) }} />
          <TextEdit {...{ item, edit }} field="label" />
          <Button variant="ghost" data-native-control title={tr("표시 삭제")} onClick={remove}>
            <Trash2 />
          </Button>
        </div>
        <select
          aria-label={tr("검토 상태")}
          value={item.status}
          onChange={(e) => edit({ ...item, status: e.target.value })}
        >
          {statuses.map((s) => (
            <option key={s} value={s}>
              {tr(s)}
            </option>
          ))}
        </select>
        {item.status === "검토 완료" && (
          <small>{tr("이 ROI의 검토 표시입니다. 판독 서명과 수신 확인은 별도로 진행하세요.")}</small>
        )}
        <TextEdit {...{ item, edit }} field="note" />
        <div className="rv-line">
          <b>
            {sliceName} {tr("범위")}
          </b>
          <span>
            {item.first + 1} – {item.last + 1} / {d}
          </span>
        </div>
        <div className="rv-interval">
          <input
            type="range"
            aria-label={tr("표시 시작")}
            min={1}
            max={d}
            value={item.first + 1}
            onChange={(e) =>
              edit({
                ...item,
                first: Math.min(item.anchor, +e.target.value - 1),
              })
            }
          />
          <input
            type="range"
            aria-label={tr("표시 끝")}
            min={1}
            max={d}
            value={item.last + 1}
            onChange={(e) =>
              edit({
                ...item,
                last: Math.max(item.anchor, +e.target.value - 1),
              })
            }
          />
        </div>
        <div className="iv-actions">
          <Button variant="ghost" data-native-control
            disabled={index > item.anchor}
            onClick={() => edit({ ...item, first: index })}
          >
            {tr("시작 지정")}
          </Button>
          <Button variant="ghost" data-native-control onClick={() => seek(item.anchor)}>
            {tr("기준")} {item.anchor + 1}
          </Button>
          <Button variant="ghost" data-native-control
            disabled={index < item.anchor}
            onClick={() => edit({ ...item, last: index })}
          >
            {tr("끝 지정")}
          </Button>
        </div>
        {other && (
          <div className="iv-actions">
            <Button variant="ghost" data-native-control onClick={link}>
              {linked ? (
                <>
                  <Unlink2 />
                  {tr("추적 연결 해제")}
                </>
              ) : (
                <>
                  <Link2 />
                  {tr("두 표시를 같은 부위로 연결")}
                </>
              )}
            </Button>
          </div>
        )}
      </section>
      <section>
        <h2>
          {tr("연속")} {sliceName} {tr("분석")}
          <em>{unit(meta)}</em>
        </h2>
        {error && <p>{error}</p>}
        {profile && (
          <>
            <div className="rv-line">
              <b>{tr("표시 면적")}</b>
              <span>
                {profile.area != null
                  ? profile.area.toFixed(1) + " mm²"
                  : profile.count + " px"}
              </span>
            </div>
            {frame ? (
              <>
                <div className="rv-line">
                  <b>{tr("평균 ± 표준편차")}</b>
                  <span>
                    {frame.mean.toFixed(1)} ± {frame.sd.toFixed(1)}
                  </span>
                </div>
                <div className="rv-line">
                  <b>{tr("최소 / 최대")}</b>
                  <span>
                    {frame.min.toFixed(1)} / {frame.max.toFixed(1)}
                  </span>
                </div>
              </>
            ) : (
              <Button variant="ghost" data-native-control onClick={() => seek(item.anchor)}>
                {tr("표시 범위로 이동")}
              </Button>
            )}
            <SignalPlot {...{ profile, index, meta, seek }} />
          </>
        )}
      </section>
      <section>
        <h2>
          <Box />
          {tr("신호 범위와 모형")}
        </h2>
        <div className="rv-line" key={item.low + "-" + item.high}>
          <Input data-native-control
            aria-label={tr("영역 최솟값")}
            ref={low}
            type="number"
            defaultValue={item.low}
          />
          <span>–</span>
          <Input data-native-control
            aria-label={tr("영역 최댓값")}
            ref={high}
            type="number"
            defaultValue={item.high}
          />
          <Button variant="ghost" data-native-control onClick={setRange}>{tr("적용")}</Button>
        </div>
        {profile && (
          <p>
            {tr("범위 내")} {profile.selected.toLocaleString()}
            {tr("개")}{" "}
            {profile.ml != null ? " · " + profile.ml.toFixed(3) + " mL" : ""}
          </p>
        )}
        {meta.stack && item.last > item.first ? (
          <>
            <div className="iv-actions">
              <Button variant="ghost" data-native-control
                disabled={!profile?.selected}
                aria-pressed={show}
                onClick={() => model((v) => !v)}
              >
                {tr("영역 3D")} {show ? tr("닫기") : tr("보기")}
              </Button>
            </div>
            {show && !!profile?.selected && (
              <Model {...{ engine, series, item, fail }} />
            )}
          </>
        ) : (
          <p>
            {tr("3D는 공간 정보가 있는 연속 단면 두 장 이상에서 지원합니다.")}
          </p>
        )}
      </section>
    </>
  );
}
