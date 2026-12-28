import { clinicClients, check } from "../clinicRpc";
import {
  type MyAppointment,
  MyBookingOffer_Action as Action,
} from "../clinic_pb";
import { Code, ConnectError } from "@connectrpc/connect";
import {
  canRequestVisit,
  bookingRequest,
  bookingResult,
  appointmentPage,
  visitRequest,
  visitReference,
  appointmentStatus,
} from "./appointments";
import { useMyRecords } from "./useMyRecords";
import { ChartPager } from "../ChartPager";
import { Account } from "@/auth/Access";
import { memo, useState, useRef, useEffect } from "react";
import { allowed, enabled, accessToken, unauthorized } from "@/auth/session";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/i18n";
import { BodyTrends } from "../trends/BodyTrends";

export const MyRecordsPanel = memo(function MyRecordsPanel() {
  const ko = useLocale() === "ko";
  const [shown, setShown] = useState(false);
  if (!enabled || !allowed("patient")) return null;
  return (
    <div>
      <Button
        variant="outline"
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
      >
        {ko ? "내 기록" : "My records"}
      </Button>
      {shown && <MyRecords />}
    </div>
  );
});

export default function PatientPage() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <Account />
      <MyRecords />
    </main>
  );
}

function MyRecords() {
  const ko = useLocale() === "ko";
  const { data, busy, failed, load, clear, appointments, messages, releases } =
    useMyRecords();
  return (
    <section
      className="mx-auto grid max-w-2xl gap-4 p-4"
      aria-label={ko ? "내 건강 기록" : "My health records"}
    >
      <h2 className="font-semibold">
        {ko ? "내 건강 기록" : "My health records"}
      </h2>
      <p>
        {ko
          ? "로그인한 본인의 예약과 공개된 측정값·판독 요약입니다."
          : "View your appointments, released measurements and report summaries."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || !enabled || !allowed("patient")}
          onClick={() => load()}
        >
          {ko ? "내 기록 조회" : "Load my records"}
        </Button>
        <Button
          variant="outline"
          disabled={busy || !enabled || !allowed("patient")}
          onClick={() => appointments()}
        >
          {ko ? "내 예약 조회" : "My appointments"}
        </Button>
        <Button
          variant="outline"
          disabled={busy || !enabled || !allowed("patient")}
          onClick={() => messages()}
        >
          {ko ? "받은 메시지" : "My messages"}
        </Button>
        <Button
          variant="outline"
          disabled={busy || !enabled || !allowed("patient")}
          onClick={() => releases()}
        >
          {ko ? "공개 이력" : "Release history"}
        </Button>
        <Button variant="outline" onClick={clear}>
          {ko ? "화면 지우기" : "Clear view"}
        </Button>
      </div>
      {(!enabled || !allowed("patient") || failed) && (
        <p role="alert">
          {ko
            ? "내 기록을 조회할 수 없습니다. 권한을 확인하고 첫 페이지부터 다시 조회하세요."
            : "Cannot read records. Check access and reload from the first page."}
        </p>
      )}
      {busy && <p role="status">{ko ? "조회 중…" : "Loading…"}</p>}
      {data?.kind === "releases" && (
        <section
          aria-label={ko ? "공개 이력" : "Release history"}
          className="grid gap-3"
        >
          <ChartPager
            links={data.links}
            go={releases}
            listLabel={ko ? "공개 이력 페이지" : "Release history pages"}
          />
          {!data.events.length && (
            <p>{ko ? "공개 이력 없음" : "No release history"}</p>
          )}
          {data.events.map((e) => (
            <p key={e.id}>
              {e.report
                ? ko
                  ? "판독문"
                  : "Report"
                : ko
                  ? "측정값"
                  : "Measurement"}{" "}
              · v{e.version} ·{" "}
              {e.withdrawn
                ? ko
                  ? "공개 철회"
                  : "Withdrawn"
                : ko
                  ? "공개"
                  : "Released"}{" "}
              · {e.at}
            </p>
          ))}
        </section>
      )}
      {data?.kind === "messages" && (
        <section
          aria-label={ko ? "받은 메시지" : "My messages"}
          className="grid gap-3"
        >
          <ChartPager
            links={data.links}
            go={messages}
            listLabel={ko ? "메시지 페이지" : "Message pages"}
          />
          {!data.messages.length && (
            <p>{ko ? "받은 메시지 없음" : "No messages"}</p>
          )}
          {data.messages.map((m) => (
            <details key={m.messageId}>
              <summary>
                {m.subject} · {m.sender} · {m.releasedAt}
              </summary>
              <p className="whitespace-pre-wrap break-words">{m.text}</p>
            </details>
          ))}
        </section>
      )}
      {data?.kind === "appointments" && (
        <AppointmentList data={data} appointments={appointments} />
      )}
      {data?.kind === "records" && (
        <>
          <ChartPager links={data.links} go={load} />
          <BodyTrends panels={data.panels} />
          {!data.panels.length && (
            <p>{ko ? "공개된 측정값 없음" : "No released readings"}</p>
          )}
          {!data.reports.length && (
            <p>{ko ? "공개된 판독 없음" : "No released reports"}</p>
          )}
          {data.reports.map((r) => (
            <details key={r.reportId}>
              <summary>
                {r.title} · v{r.version} · {r.releasedAt}
              </summary>
              <p className="whitespace-pre-wrap">{r.summary}</p>
            </details>
          ))}
        </>
      )}
    </section>
  );
}

function VisitRequest({ row }: { row: MyAppointment }) {
  const ko = useLocale() === "ko";
  const active = useRef<AbortController | null>(null);
  const [state, setState] = useState<"idle" | "pending" | "unknown">("idle");
  const [reference, setReference] = useState(row.confirmationReference);
  useEffect(() => () => active.current?.abort(), []);
  if (reference)
    return (
      <p>
        {ko ? "진료확인서 신청 접수" : "Visit confirmation requested"} ·{" "}
        {reference}
      </p>
    );
  if (!canRequestVisit(row)) return null;
  if (state === "unknown")
    return (
      <p role="alert">
        {ko
          ? "접수 여부를 확인할 수 없습니다. 내 예약을 다시 조회하세요."
          : "Request status unknown. Reload my appointments to verify."}
      </p>
    );
  async function send() {
    if (
      active.current ||
      state !== "idle" ||
      !window.confirm(
        (ko ? "진료확인서를 신청할까요?" : "Request a visit confirmation?") +
          " " +
          row.clinic +
          " · " +
          row.startsAt,
      )
    )
      return;
    const ctrl = (active.current = new AbortController());
    setState("pending");
    let token;
    try {
      token = accessToken("patient");
      check(token);
      const c = clinicClients(
        location.origin + "/api/emr/v1",
        token,
        ctrl.signal,
      );
      const q = visitRequest(row, crypto.randomUUID());
      const receipt = await c.patient.requestVisitConfirmation(q, c.options);
      ctrl.signal.throwIfAborted();
      check(token === accessToken("patient"));
      setReference(visitReference(row, q, receipt));
    } catch (e) {
      if (!ctrl.signal.aborted) {
        if (token && ConnectError.from(e).code === Code.Unauthenticated)
          unauthorized(token);
        setState("unknown");
      }
    }
  }
  return (
    <Button
      variant="outline"
      disabled={state !== "idle" || !allowed("patient")}
      onClick={send}
    >
      {ko ? "진료확인서 신청" : "Request visit confirmation"}
    </Button>
  );
}

function AppointmentList({
  data,
  appointments,
}: {
  data: ReturnType<typeof appointmentPage>;
  appointments: ReturnType<typeof useMyRecords>["appointments"];
}) {
  const ko = useLocale() === "ko";
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<MyAppointment | null>();
  useEffect(() => () => active.current?.abort(), []);
  if (result !== undefined)
    return (
      <div>
        {result ? (
          <p role="status">
            {result.clinic} · {result.service} · {result.startsAt} ·{" "}
            {appointmentStatus(result.state, ko)}
          </p>
        ) : (
          <p role="alert">
            {ko
              ? "처리 결과가 불분명합니다. 예약을 다시 조회하세요."
              : "Outcome unknown. Reload appointments to verify."}
          </p>
        )}
        <Button onClick={() => appointments()}>
          {ko ? "예약 다시 조회" : "Reload appointments"}
        </Button>
      </div>
    );
  async function change(
    o: (typeof data.offers)[number]["offer"],
    summary: string,
  ) {
    if (active.current || !window.confirm(summary)) return;
    const ctrl = (active.current = new AbortController());
    setPending(true);
    const token = accessToken("patient");
    try {
      check(token);
      const c = clinicClients(
        location.origin + "/api/emr/v1",
        token,
        ctrl.signal,
      );
      const q = bookingRequest(o, crypto.randomUUID());
      const r = await c.patient.changeMyAppointment(q, c.options);
      ctrl.signal.throwIfAborted();
      check(token === accessToken("patient"));
      setResult(bookingResult(o, q, r));
    } catch (e) {
      if (!ctrl.signal.aborted) {
        if (token && ConnectError.from(e).code === Code.Unauthenticated)
          unauthorized(token);
        setResult(null);
      }
    }
  }
  return (
    <section
      className="grid gap-3"
      aria-label={ko ? "내 예약" : "My appointments"}
    >
      {data.offers.map(({ offer: o, previous }) => {
        const action = (
          ko
            ? ["", "예약 신청", "예약 변경", "예약 취소"]
            : ["", "Book", "Reschedule", "Cancel appointment"]
        )[o.action];
        const summary = [
          action,
          o.clinic,
          o.service,
          (o.action === Action.MOVE ? previous + " → " : "") +
            o.startsAt +
            " – " +
            o.endsAt,
        ].join(" · ");
        return (
          <div key={o.offerId}>
            <p>{summary}</p>
            <Button
              variant="outline"
              disabled={pending || !allowed("patient")}
              onClick={() => change(o, summary)}
            >
              {action}
            </Button>
          </div>
        );
      })}
      <ChartPager
        links={data.links}
        go={appointments}
        listLabel={ko ? "예약 페이지" : "Appointment pages"}
      />
      {!data.appointments.length && (
        <p>{ko ? "예약 없음" : "No appointments"}</p>
      )}
      {data.appointments.map((a) => (
        <article key={a.appointmentId}>
          <strong>
            {a.clinic} · {a.service} · {appointmentStatus(a.state, ko)}
          </strong>
          <p>
            <time dateTime={a.startsAt}>{a.startsAt}</time> –{" "}
            <time dateTime={a.endsAt}>{a.endsAt}</time>
          </p>
          {a.location && <p>{a.location}</p>}
          <VisitRequest row={a} />
        </article>
      ))}
    </section>
  );
}
