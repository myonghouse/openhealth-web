import { useState, type ReactNode } from "react";
import { useLocale } from "@/i18n";
import { Button } from "@/components/ui/button";
import type { Report } from "./clinic_pb";
import { compareReferences } from "./reportHistoryModel";

export function ReportHistory({
  rows,
  current,
  close,
  details,
}: {
  rows: Report[];
  current: Report;
  close: () => void;
  details: (row: Report) => ReactNode;
}) {
  const ko = useLocale() === "ko",
    t = (k: string, e: string) => (ko ? k : e);
  const [index, setIndex] = useState(0);
  const prior = rows[index];
  const { kept, added, removed } = compareReferences(
    prior?.input?.attachmentRefs ?? [],
    current.input!.attachmentRefs,
  );
  return (
    <section
      aria-label={t("판독 비교", "Report comparison")}
      className="grid gap-2"
    >
      {prior ? (
        <>
          <label>
            {t("비교할 버전", "Compare revision")}{" "}
            <select
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {rows.map((row, i) => (
                <option key={row.version} value={i}>
                  v{row.version} · {row.signedAt} {row.reason}
                </option>
              ))}
            </select>
          </label>
          <p>
            PDF · {t("유지", "Kept")} {kept} · {t("추가", "Added")} {added} ·{" "}
            {t("제외", "Removed")} {removed}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {[prior, current].map((r) => (
              <article key={r.version} className="min-w-0 break-words">
                <strong>
                  {r === prior
                    ? t("이전 저장본", "Previous")
                    : t("현재 저장본", "Current saved")}{" "}
                  v{r.version}
                </strong>
                <p>
                  {r.signedBy} {r.signedAt} {r.reason}
                </p>
                {r.input!.findings.map((f, i) => (
                  <p key={i}>
                    {[f.location, f.side, f.text, f.size, f.unit]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ))}
                <p>
                  {t("결론", "Impression")} · {r.input!.impression}
                </p>
                <p>
                  {t("권고", "Recommendation")} · {r.input!.recommendation}
                </p>
                {details(r)}
              </article>
            ))}
          </div>
        </>
      ) : (
        <p>{t("이전 버전 없음", "No prior revision")}</p>
      )}
      <Button variant="outline" onClick={close}>
        {t("비교 닫기", "Close comparison")}
      </Button>
    </section>
  );
}
