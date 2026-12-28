import { Button } from "@/components/ui/button";
import { tr } from "@/i18n";
import { Pencil, Download, Trash2 } from "lucide-react";
import {
  save,
  type Series,
  type Mark,
  type Plane,
  type Triple,
} from "../engine";
export function AnnotationList({
  meta,
  marks,
  setMarks,
  position,
  setPosition,
  setSolo,
}: {
  meta: Series;
  marks: Mark[];
  setMarks: (m: Mark[]) => void;
  position: Triple;
  setPosition: (p: Triple) => void;
  setSolo: (p: Plane) => void;
}) {
  return (
    <section>
      <h2>
        <Pencil /> {tr("주석")} <em>{marks.length}</em>
      </h2>
      {marks.map((m, i) => (
        <Button variant="ghost" data-native-control
          className="iv-note"
          key={i}
          onClick={() => {
            if (m.plane === "volume" || m.plane === "mesh" || m.plane === "mip")
              return;
            const p: Triple = [...position];
            if (m.index >= 0)
              p[m.plane === "axial" ? 2 : m.plane === "coronal" ? 1 : 0] =
                m.index;
            setPosition(p);
            setSolo(m.plane);
          }}
        >
          {m.plane} · {m.index === -1 ? tr("전체") : m.index + 1} ·{" "}
          {m.label || tr("자유선")}
        </Button>
      ))}
      <div className="iv-actions">
        <Button variant="ghost" data-native-control
          disabled={!marks.length}
          onClick={() =>
            save(
              new Blob(
                [
                  JSON.stringify({
                    dims: meta.dims,
                    spacing: meta.spacing,
                    marks,
                  }),
                ],
                { type: "application/json" },
              ),
              "annotations.json",
            )
          }
        >
          <Download /> JSON
        </Button>
        <Button variant="ghost" data-native-control
          disabled={!marks.length}
          onClick={() => {
            if (confirm(tr("이 시리즈의 주석을 모두 지울까요?"))) setMarks([]);
          }}
        >
          <Trash2 /> {tr("지우기")}
        </Button>
      </div>
    </section>
  );
}
