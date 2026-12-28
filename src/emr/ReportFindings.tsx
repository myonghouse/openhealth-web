import { create, equals } from "@bufbuild/protobuf";
import {
  FindingSchema,
  FrameSchema,
  type Finding,
  type Frame,
} from "./clinic_pb";
import { useLocale } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { units } from "./reportPublication";
export { validFindings } from "./reportPublication";
export function ReportFindings({
  items,
  setItems,
  frames,
}: {
  items: Finding[];
  setItems: (items: Finding[]) => void;
  frames: Frame[];
}) {
  const ko = useLocale() === "ko";
  return (
    <>
      {items.map((f, i) => {
        const edit = (change: Partial<Finding>) =>
          setItems(items.map((v, j) => (i === j ? { ...v, ...change } : v)));
        return (
          <div className="grid gap-2" key={i}>
            <label>
              {i === 0
                ? ko
                  ? "소견"
                  : "Findings"
                : (ko ? "소견 " : "Finding ") + (i + 1)}
              <Textarea
                value={f.text}
                onChange={(e) => edit({ text: e.target.value })}
              />
            </label>
            <details>
              <summary>
                {ko ? "위치·크기·근거 영상" : "Location, size and evidence"}
              </summary>
              <div className="grid gap-2 sm:grid-cols-2">
                <label>
                  {ko ? "부위" : "Location"}
                  <Input
                    value={f.location}
                    onChange={(e) => edit({ location: e.target.value })}
                  />
                </label>
                <label>
                  {ko ? "좌우" : "Side"}
                  <Input
                    value={f.side}
                    onChange={(e) => edit({ side: e.target.value })}
                  />
                </label>
                <label>
                  {ko ? "크기" : "Size"}
                  <Input
                    inputMode="decimal"
                    value={f.size}
                    onChange={(e) => edit({ size: e.target.value })}
                  />
                </label>
                <label>
                  {ko ? "단위" : "Unit"}
                  <select
                    value={f.unit}
                    onChange={(e) => edit({ unit: e.target.value })}
                  >
                    <option value="">—</option>
                    {units.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
              </div>
              {f.frames.map((v, n) => (
                <div key={n}>
                  {v.sopUid} #{v.frameNumber}{" "}
                  {!f.annotationId && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        edit({ frames: f.frames.filter((_, k) => k !== n) })
                      }
                    >
                      {ko ? "연결 해제" : "Unlink"}
                    </Button>
                  )}
                </div>
              ))}
              {!f.annotationId &&
                frames
                  .filter(
                    (v) =>
                      v.frameNumber > 0 &&
                      !f.frames.some((a) => equals(FrameSchema, a, v)),
                  )
                  .map((v) => (
                    <Button
                      variant="outline"
                      key={v.sopUid + ":" + v.frameNumber}
                      onClick={() => edit({ frames: [...f.frames, v] })}
                    >
                      {ko ? "근거 연결" : "Link frame"} · {v.sopUid} #
                      {v.frameNumber}
                    </Button>
                  ))}
            </details>
            {items.length > 1 && (
              <Button
                variant="ghost"
                onClick={() => setItems(items.filter((_, j) => i !== j))}
              >
                {ko ? "소견 삭제" : "Remove finding"}
              </Button>
            )}
          </div>
        );
      })}
      <Button
        variant="outline"
        onClick={() => setItems([...items, create(FindingSchema)])}
      >
        {ko ? "소견 추가" : "Add finding"}
      </Button>
    </>
  );
}
