import { MeasurementValues } from "./BodyRevisions";
import { screeningTasks } from "./screeningResult";
import { useState } from "react";
import { useLocale } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FollowUpChange_Action as A,
  FollowUpSource_Kind as K,
  FollowUpTask_State as S,
  type ScreeningResult,
  type FollowUpList,
  type FollowUpSource,
  type FollowUpTask,
  type FollowUpChange,
} from "./clinic_pb";
import { totals, sourceKey, makeChange, clinicDate } from "./followUpModel";
type Props = {
  list: FollowUpList;
  result?: ScreeningResult;
  openResult: (source?: FollowUpSource) => void;
  writable: boolean;
  save: (cmd: FollowUpChange, done: () => void) => void;
};
export function FollowUps({ list, writable, save, result, openResult }: Props) {
  const ko = useLocale() === "ko",
    t = (k: string, e: string) => (ko ? k : e);
  const [selection, setSelection] = useState<{
    source: FollowUpSource;
    task?: FollowUpTask;
    action: A;
  }>();
  const [assignee, setAssignee] = useState(""),
    [dueDate, setDueDate] = useState(""),
    [reason, setReason] = useState(""),
    [visitId, setVisitId] = useState("");
  function choose(source: FollowUpSource, action: A, task?: FollowUpTask) {
    setSelection({ source, action, task });
    setDueDate(task?.dueDate ?? list.clinicDate);
    setAssignee(task?.assignee ?? "");
    setReason("");
    setVisitId("");
  }
  const label = (s: FollowUpSource) =>
    [
      s.kind === K.SCREENING ? t("검진", "Screening") : t("판독", "Report"),
      s.title,
      s.recordId,
      "v" + s.version,
    ].join(" · ");
  const counts = totals(list);
  const current =
    selection?.task &&
    list.tasks.find((row) => row.taskId === selection.task?.taskId);
  const stale =
    selection &&
    (selection.task
      ? !current ||
        current.version !== selection.task.version ||
        current.state !== S.OPEN ||
        !current.source ||
        sourceKey(current.source) !== sourceKey(selection.source)
      : !list.sources.some(
          (s) => sourceKey(s) === sourceKey(selection.source),
        ));
  const visits = stale ? [] : (current?.eligibleVisits ?? []);
  const selectedVisit = visits.some((v) => v.visitId === visitId)
    ? visitId
    : "";
  // A removed visit must not become selected again if a later refresh restores it.
  if (visitId && !selectedVisit) setVisitId("");
  const a = selection?.action,
    schedule = a === A.SCHEDULE || a === A.RESCHEDULE;
  return (
    <section className="grid gap-3">
      <p>
        {list.clinicDate} · {t("미통보", "Unnotified")} {counts.unsent} ·{" "}
        {t("미확인", "Unacknowledged")} {counts.pending} ·{" "}
        {t("기한 경과", "Overdue")} {counts.late}
      </p>
      {list.sources.map((s) => (
        <div key={sourceKey(s)}>
          {label(s)}{" "}
          {s.kind === K.SCREENING && (
            <Button variant="outline" onClick={() => openResult(s)}>
              {t("검진 결과 보기", "View screening result")}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={!writable}
            onClick={() => choose(s, A.SCHEDULE)}
          >
            {t("재검 등록", "Schedule follow-up")}
          </Button>
        </div>
      ))}
      {result && (
        <ScreeningDetail row={result} list={list} close={() => openResult()} />
      )}
      {!list.tasks.length && <p>{t("재검 일정 없음", "No follow-ups")}</p>}
      {list.tasks.map((r) => (
        <div key={r.taskId} className="grid gap-1">
          <strong>{label(r.source!)}</strong>
          <p>
            {r.taskId} · {r.assignee} · {r.dueDate} ·{" "}
            {r.state === S.OPEN && r.dueDate < list.clinicDate
              ? t("기한 경과", "Overdue")
              : ko
                ? ["", "예정", "완료", "취소"][r.state]
                : S[r.state]}{" "}
            {r.visitId} {r.reason}
          </p>
          {r.state === S.OPEN && (
            <div className="flex gap-2">
              {[A.RESCHEDULE, A.COMPLETE, A.CANCEL].map((act, i) => (
                <Button
                  key={act}
                  variant="outline"
                  disabled={!writable}
                  onClick={() => choose(r.source!, act, r)}
                >
                  {
                    [
                      t("일정 변경", "Reschedule"),
                      t("완료", "Complete"),
                      t("취소", "Cancel"),
                    ][i]
                  }
                </Button>
              ))}
            </div>
          )}
        </div>
      ))}
      {selection && (
        <div className="grid gap-2">
          <strong>
            {label(selection.source)} {selection.task?.taskId}
          </strong>
          {schedule && (
            <>
              <label>
                {t("재검 담당자", "Assigned to")}
                <Input
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                />
              </label>
              <label>
                {t("재검 기한", "Due date")}
                <Input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </label>
            </>
          )}
          {a === A.COMPLETE && (
            <label>
              {t("후속 방문", "Follow-up visit")}
              <select
                disabled={!visits.length}
                value={selectedVisit}
                onChange={(e) => setVisitId(e.target.value)}
              >
                <option value="">
                  {visits.length
                    ? t("방문 선택", "Select a visit")
                    : t(
                        "연결 가능한 방문 없음 · 새로고침하세요",
                        "No eligible visits. Refresh the list.",
                      )}
                </option>
                {visits.map((v) => (
                  <option key={v.visitId} value={v.visitId}>
                    {v.visitDate} · {v.visitId}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(a === A.CANCEL || a === A.RESCHEDULE) && (
            <label>
              {t("변경 사유", "Reason")}
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}
          {stale && (
            <p role="alert">
              {t("최신 항목을 다시 선택하세요.", "Reselect the latest item.")}
            </p>
          )}
          <Button
            disabled={
              !writable ||
              !!stale ||
              (schedule && (!assignee.trim() || !clinicDate(dueDate))) ||
              (a === A.COMPLETE && !selectedVisit) ||
              ((a === A.RESCHEDULE || a === A.CANCEL) && !reason.trim())
            }
            onClick={() =>
              save(
                makeChange(selection.source, current, selection.action, {
                  assignee,
                  dueDate,
                  reason,
                  visitId,
                }),
                () => setSelection(undefined),
              )
            }
          >
            {a === A.CANCEL
              ? t("취소 확정", "Confirm cancellation")
              : t("재검 저장", "Save follow-up")}
          </Button>
          <Button variant="ghost" onClick={() => setSelection(undefined)}>
            {t("닫기", "Dismiss")}
          </Button>
        </div>
      )}
    </section>
  );
}

function ScreeningDetail({
  row,
  list,
  close,
}: {
  row: ScreeningResult;
  list: FollowUpList;
  close: () => void;
}) {
  const ko = useLocale() === "ko",
    t = (k: string, e: string) => (ko ? k : e);
  const tasks = screeningTasks(row, list);
  return (
    <section
      className="grid gap-2"
      aria-label={t("검진 결과", "Screening result")}
    >
      <h3>
        {row.screeningDate} · {row.identity!.screeningId} · v
        {row.identity!.version}
      </h3>
      <p>{row.summary}</p>
      {row.recommendation && (
        <p>
          {t("권고", "Recommendation")} · {row.recommendation}
        </p>
      )}
      {row.bodyCitations.map(({ cited, latest }) => (
        <article key={cited!.panelId}>
          <h4>
            {t("체성분", "Body composition")} · {cited!.panelId} ·{" "}
            {cited!.input!.measuredAt} · {cited!.input!.deviceId}
          </h4>
          <MeasurementValues
            panel={cited!}
            label={t("검진 인용본", "Cited measurement")}
          />
          {latest!.version !== cited!.version && (
            <MeasurementValues
              panel={latest!}
              label={t("최신본", "Latest measurement")}
            />
          )}
        </article>
      ))}
      <h4>{t("연결된 판독", "Linked reports")}</h4>
      {!row.reports.length && (
        <p>{t("연결된 판독 없음", "No linked reports")}</p>
      )}
      {row.reports.map((link) => {
        const r = link.report!,
          study = link.study!;
        return (
          <article key={r.reportId}>
            <strong>
              {study.modality} · {study.description} · {study.studyUid} ·{" "}
              {r.reportId} v{r.contentVersion}
            </strong>
            <p>
              {r.signedBy} · {r.signedAt}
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
            {r.input!.recommendation && (
              <p>
                {t("권고", "Recommendation")} · {r.input!.recommendation}
              </p>
            )}
            {r.addenda.map((a) => (
              <p key={a.version}>
                {t("추기", "Addendum")} v{a.version} · {a.text} · {a.signedBy} ·{" "}
                {a.signedAt}
              </p>
            ))}
          </article>
        );
      })}
      <h4>
        {t("연결된 후속 조치", "Linked follow-ups")} · {tasks.length}
      </h4>
      {tasks.map((r) => (
        <p key={r.taskId}>
          {r.source!.recordId} v{r.source!.version} · {r.taskId} · {r.assignee}{" "}
          · {r.dueDate} ·{" "}
          {r.state === S.OPEN
            ? t("진행 중", "Open")
            : r.state === S.COMPLETED
              ? t("완료", "Completed")
              : t("취소", "Cancelled")}{" "}
          {r.visitId} {r.reason}
        </p>
      ))}
      <Button variant="outline" onClick={close}>
        {t("결과 닫기", "Close result")}
      </Button>
    </section>
  );
}
