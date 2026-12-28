import { useEffect, useRef, useState } from "react";
import { Code, ConnectError } from "@connectrpc/connect";
import { allowed, accessToken, enabled, unauthorized } from "@/auth/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/i18n";
import { ChartPager } from "./ChartPager";
import { clinicClients, check } from "./clinicRpc";
import { pageRequest, type PageTarget } from "./paging";
import { queuePage, validQueueScope, type QueueScope } from "./receptionModel";

export function ReceptionQueue() {
  const ko = useLocale() === "ko";
  const [open, setOpen] = useState(false);
  if (!enabled || !allowed("queue")) return null;
  return (
    <div>
      <Button
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {ko ? "기관 접수 대기열" : "Reception queue"}
      </Button>
      {open && <QueueBrowser ko={ko} />}
    </div>
  );
}
function QueueBrowser({ ko }: { ko: boolean }) {
  const [scope, setScope] = useState<QueueScope>({
    facilityId: "",
    serviceDate: "",
    department: "",
  });
  const [page, setPage] = useState<ReturnType<typeof queuePage>>();
  const [phase, setPhase] = useState<"idle" | "loading" | "failed">("idle");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function change(next: QueueScope) {
    active.current?.abort();
    active.current = null;
    setPage(undefined);
    setPhase("idle");
    setScope(next);
  }
  async function load(target?: PageTarget) {
    if (active.current || !validQueueScope(scope)) return;
    const ctrl = (active.current = new AbortController());
    setPage(undefined);
    setPhase("loading");
    let token;
    try {
      token = accessToken("queue");
      check(token);
      const c = clinicClients(
        location.origin + "/api/emr/v1",
        token,
        ctrl.signal,
      );
      const reply = await c.reception.listQueue(
        { ...scope, page: pageRequest(target) },
        c.options,
      );
      ctrl.signal.throwIfAborted();
      check(token === accessToken("queue"));
      setPage(queuePage(scope, reply, target));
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
  }
  return (
    <section
      className="mt-4 grid gap-3"
      aria-label={ko ? "기관 접수 대기열" : "Reception queue"}
    >
      <label>
        {ko ? "기관 ID" : "Facility ID"}
        <Input
          autoComplete="off"
          value={scope.facilityId}
          onChange={(e) => change({ ...scope, facilityId: e.target.value })}
        />
      </label>
      <label>
        {ko ? "진료일" : "Service date"}
        <Input
          type="date"
          value={scope.serviceDate}
          onChange={(e) => change({ ...scope, serviceDate: e.target.value })}
        />
      </label>
      <label>
        {ko ? "진료과 (선택)" : "Department (optional)"}
        <Input
          value={scope.department}
          onChange={(e) => change({ ...scope, department: e.target.value })}
        />
      </label>
      <Button
        disabled={!validQueueScope(scope) || phase === "loading"}
        onClick={() => load()}
      >
        {ko ? "대기열 조회" : "Refresh queue"}
      </Button>
      {phase === "failed" && (
        <p role="alert">
          {ko
            ? "조회 조건과 대기열 권한을 확인하세요."
            : "Check queue filters and access."}
        </p>
      )}
      {page && (
        <>
          <ChartPager
            links={page.links}
            go={load}
            listLabel={ko ? "대기열 페이지" : "Queue pages"}
          />
          {!page.rows.length && (
            <p>{ko ? "접수 내역 없음" : "No active tickets"}</p>
          )}
          {page.rows.map((r) => (
            <article key={r.ticketNumber}>
              <strong>
                #{r.ticketNumber} · {r.department} ·{" "}
                {
                  (ko
                    ? ["", "대기", "진료 중", "수납 대기"]
                    : ["", "Waiting", "In visit", "Checkout"])[r.stage]
                }
              </strong>
              <p>{r.checkedInAt}</p>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
