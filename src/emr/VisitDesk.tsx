import { NotebookPen } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useLocale } from "@/i18n";
import type { Summary } from "@/types";

const categories = {
  appointment: ["예약", "Appointment"],
  soap: ["진료 기록", "SOAP note"],
  vital: ["활력징후", "Vital sign"],
  condition: ["건강 문제", "Problem"],
  allergy: ["알레르기", "Allergy"],
  medication: ["복약", "Medication"],
  prescription: ["처방 초안", "Prescription draft"],
  lab: ["검사", "Lab order"],
  imaging: ["영상 의뢰", "Imaging order"],
  referral: ["의뢰", "Referral"],
  follow: ["후속 일정", "Follow-up"],
  immunization: ["예방접종", "Immunization"],
  procedure: ["시술", "Procedure"],
  goal: ["환자 목표", "Patient goal"],
  device: ["의료기기", "Medical device"],
  family: ["가족력", "Family history"],
  social: ["사회력", "Social history"],
  team: ["진료팀", "Care team"],
  directive: ["사전의료의향 기록", "Advance directive"],
  addendum: ["추가 기록", "Addendum"],
} as const;
type Kind = keyof typeof categories;
type Entry = { kind: Kind; date: string; fields: string[]; history: string[] };
export type VisitBook = Map<string, Entry[]>;
export function VisitDesk({
  row,
  entries,
  update,
}: {
  row: Summary;
  entries: Entry[];
  update: (entries: Entry[]) => void;
}) {
  const language = useLocale() === "ko" ? 0 : 1;
  const t = (ko: string, en: string) => (language === 0 ? ko : en);
  const [kind, choose] = useState<Kind>("appointment");
  const [filter, search] = useState("");
  const [open, show] = useState(false);
  const labels =
    kind === "soap"
      ? [
          t("주관적 증상", "Subjective"),
          t("객관적 소견", "Objective"),
          t("평가", "Assessment"),
          t("계획", "Plan"),
        ]
      : kind === "vital"
        ? [t("항목", "Measurement"), t("측정값", "Value"), t("단위", "Unit")]
        : kind === "prescription"
          ? [
              t("약품", "Medication"),
              t("용량과 단위", "Dose and unit"),
              t("투여 경로 및 빈도", "Route and frequency"),
            ]
          : [t("내용", "Description")];
  const stages = (k: Kind) =>
    k === "appointment"
      ? [
          t("접수", "Check in"),
          t("진료 시작", "Start visit"),
          t("진료 종료", "Complete visit"),
        ]
      : k === "lab" || k === "imaging"
        ? [t("결과 기록", "Record result"), t("결과 확인", "Acknowledge")]
        : k === "follow" || k === "referral" || k === "goal"
          ? [t("완료", "Complete")]
          : [];
  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={t("진료 초안", "Visit drafts")}
          title={t("진료 초안", "Visit drafts")}
        >
          <NotebookPen />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[88dvh] overflow-auto sm:max-w-2xl">
        <DialogTitle>
          {row.name} · {row.identifier || row.id} · {row.birth}
        </DialogTitle>
        <DialogDescription>
          {t(
            "임시 기록입니다. 페이지를 나가거나 새로 고치면 사라집니다. 서버 저장, 처방 전송 및 차트 반영은 되지 않습니다.",
            "Temporary drafts disappear on leaving or reloading the page. No chart changes, server writes or order transmission.",
          )}
        </DialogDescription>
        <label>
          {t("기록 유형", "Record type")}
          <select
            className="block h-9 w-full rounded-md border bg-background px-3 text-sm"
            value={kind}
            onChange={(e) => choose(e.target.value as Kind)}
          >
            {Object.entries(categories).map(([k, v]) => (
              <option key={k} value={k}>
                {v[language]}
              </option>
            ))}
          </select>
        </label>
        <form
          key={kind}
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const fields = labels.map(
              (l, i) => l + " · " + String(form.get(String(i))).trim(),
            );
            const date = String(form.get("date"));
            update([{ kind, date, fields, history: [] }, ...entries]);
            e.currentTarget.reset();
          }}
        >
          <label>
            {t("일시", "Date and time")}
            <Input name="date" type="datetime-local" required />
          </label>
          {labels.map((label, i) => (
            <label key={label}>
              {label}
              <Input
                name={String(i)}
                required
                pattern=".*\S.*"
                maxLength={2000}
              />
            </label>
          ))}
          {kind === "prescription" && (
            <label>
              <input type="checkbox" required />{" "}
              {t(
                "복약 및 알레르기 검토 완료 · 자동 상호작용 검사 없음",
                "Medications and allergies reviewed • no automatic interaction check",
              )}
            </label>
          )}
          <Button>{t("초안 추가", "Add draft")}</Button>
        </form>
        <Input
          type="search"
          aria-label={t("초안 검색", "Search drafts")}
          placeholder={t("초안 검색", "Search drafts")}
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        {entries.map((entry, i) => {
          const title = categories[entry.kind][language];
          if (
            ![title, entry.date, ...entry.fields, ...entry.history]
              .join(" ")
              .toLowerCase()
              .includes(filter.toLowerCase())
          )
            return null;
          const next = stages(entry.kind)[entry.history.length];
          const result =
            ["lab", "imaging"].includes(entry.kind) && !entry.history.length;
          return (
            <section
              className="grid gap-2 border-t pt-3 text-sm break-words"
              key={entries.length - i}
            >
              <h3 className="font-medium">
                {title} · {entry.date.replace("T", " ")}
              </h3>
              {[...entry.fields, ...entry.history].map((line, j) => (
                <p key={j}>{line}</p>
              ))}
              {next && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const value = String(
                      new FormData(e.currentTarget).get("result") ?? "",
                    ).trim();
                    update(
                      entries.map((item, j) =>
                        i === j
                          ? {
                              ...item,
                              history: [
                                ...item.history,
                                [next, value, new Date().toLocaleString()]
                                  .filter(Boolean)
                                  .join(" · "),
                              ],
                            }
                          : item,
                      ),
                    );
                  }}
                >
                  {result && (
                    <Input
                      name="result"
                      aria-label={next}
                      required
                      pattern=".*\S.*"
                      maxLength={2000}
                    />
                  )}
                  <Button variant="secondary">{next}</Button>
                </form>
              )}
            </section>
          );
        })}
      </DialogContent>
    </Dialog>
  );
}
