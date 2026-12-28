import { useEffect, useState, useRef, useCallback } from "react";
import { Code, ConnectError } from "@connectrpc/connect";
import { accessToken, allowed, enabled, unauthorized } from "@/auth/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/i18n";
import { ChartPager } from "./ChartPager";
import { check, clinicClients } from "./clinicRpc";
import { pageRequest, type PageTarget } from "./paging";
import { assignedPage, type BoardFilter } from "./followUpBoardModel";
import { FollowUpSource_Kind as Kind } from "./clinic_pb";

export function FollowUpBoard() {
  const ko = useLocale() === "ko";
  const [open, setOpen] = useState(false);
  if (!enabled || !allowed("followups")) return null;
  return (
    <div>
      <Button
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {ko ? "기관 재검 목록" : "Facility follow-ups"}
      </Button>
      {open && <Board ko={ko} />}
    </div>
  );
}
function Board({ ko }: { ko: boolean }) {
  const [filter, setFilter] = useState<BoardFilter>({
    facilityId: "",
    assignee: "",
  });
  const [page, setPage] = useState<ReturnType<typeof assignedPage>>();
  const [phase, setPhase] = useState<"idle" | "loading" | "failed">("idle");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function change(next: BoardFilter) {
    active.current?.abort();
    active.current = null;
    setPage(undefined);
    setPhase("idle");
    setFilter(next);
  }
  const load = useCallback(
    async (target?: PageTarget) => {
      if (active.current || !filter.facilityId.trim()) return;
      const ctrl = (active.current = new AbortController());
      setPage(undefined);
      setPhase("loading");
      let token;
      try {
        token = accessToken("followups");
        check(token);
        const c = clinicClients(
          location.origin + "/api/emr/v1",
          token,
          ctrl.signal,
        );
        const reply = await c.follow.listAssignedFollowUps(
          { ...filter, page: pageRequest(target) },
          c.options,
        );
        ctrl.signal.throwIfAborted();
        check(token === accessToken("followups"));
        setPage(assignedPage(filter, reply, target));
        setPhase("idle");
      } catch (e) {
        if (!ctrl.signal.aborted) {
          if (token && ConnectError.from(e).code === Code.Unauthenticated)
            unauthorized(token);
          setPhase("failed");
        }
      } finally {
        if (active.current === ctrl) active.current = null;
      }
    },
    [filter],
  );
  useEffect(() => {
    if (page?.links?.number !== 1) return;
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [page, load]);
  return (
    <section
      className="mt-4 grid gap-3"
      aria-label={ko ? "기관 재검 목록" : "Facility follow-ups"}
    >
      <label>
        {ko ? "재검 기관 ID" : "Follow-up facility ID"}
        <Input
          autoComplete="off"
          value={filter.facilityId}
          onChange={(e) => change({ ...filter, facilityId: e.target.value })}
        />
      </label>
      <label>
        {ko ? "담당자 (공란은 전체)" : "Assignee (blank for all)"}
        <Input
          autoComplete="off"
          value={filter.assignee}
          onChange={(e) => change({ ...filter, assignee: e.target.value })}
        />
      </label>
      <Button
        disabled={!filter.facilityId.trim() || phase === "loading"}
        onClick={() => load()}
      >
        {ko ? "재검 목록 조회" : "Refresh follow-ups"}
      </Button>
      {phase === "failed" && (
        <p role="alert">
          {ko
            ? "조회 조건과 재검 권한을 확인하세요."
            : "Check follow-up filters and access."}
        </p>
      )}
      {page && (
        <>
          <p role="status">
            {page.today} · {ko ? "전체" : "Open"} {page.openCount} ·{" "}
            {ko ? "기한 경과" : "Overdue"} {page.overdueCount} ·{" "}
            {ko ? "오늘" : "Due today"} {page.todayCount}
          </p>
          <p className="text-sm text-muted-foreground">
            {ko
              ? "첫 페이지는 1분마다 갱신됩니다."
              : "The first page refreshes every minute."}
          </p>
          <ChartPager
            links={page.links}
            go={load}
            listLabel={ko ? "재검 페이지" : "Follow-up pages"}
          />
          {!page.tasks.length && (
            <p>{ko ? "열린 재검 없음" : "No open follow-ups"}</p>
          )}
          {page.tasks.map((t) => (
            <article className="border-t pt-3 break-words" key={t.taskId}>
              <strong>
                {t.dueDate} ·{" "}
                {t.dueDate < page.today
                  ? ko
                    ? "기한 경과"
                    : "Overdue"
                  : t.dueDate === page.today
                    ? ko
                      ? "오늘"
                      : "Due today"
                    : ko
                      ? "예정"
                      : "Upcoming"}{" "}
                · {t.assignee}
              </strong>
              <p>
                {ko ? "환자" : "Patient"} {t.patientId} · {ko ? "재검" : "Task"}{" "}
                {t.taskId}
              </p>
              <p>
                {t.source?.kind === Kind.SCREENING
                  ? ko
                    ? "검진"
                    : "Screening"
                  : ko
                    ? "영상 판독"
                    : "Imaging report"}{" "}
                · {t.source?.recordId} · v{t.source?.version}
              </p>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
