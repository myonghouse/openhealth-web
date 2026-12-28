import { ReceiptText } from "lucide-react";
import { useState } from "react";
import { privileges } from "@/auth/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale } from "@/i18n";
import { deskRequest, DeskConflict } from "./desk";
import {
  activeCharges,
  refundablePayments,
  deskActions,
  deskFields,
  validDeskFields,
  type DeskChart,
  type DeskOperation,
} from "./deskModel";

const labels: Record<DeskOperation, [string, string]> = {
  OPEN: ["접수", "Open visit"],
  START: ["진료 시작", "Start"],
  FINISH: ["수납 대기", "Finish"],
  CLOSE: ["마감", "Close"],
  REOPEN: ["다시 열기", "Reopen"],
  CANCEL: ["접수 취소", "Cancel"],
  COVERAGE: ["보험 설정", "Coverage"],
  CHARGE: ["항목 추가", "Charge"],
  VOID: ["항목 취소", "Void charge"],
  PAYMENT: ["수납 기록", "Payment"],
  REFUND: ["환불 기록", "Refund"],
  RECEIPT: ["영수증 발행", "Receipt"],
  REVIEW: ["청구 검토", "Review"],
  PREPARE: ["로컬 청구 준비", "Prepare locally"],
  RETURN: ["검토 반려", "Return"],
};
const fieldLabels: Record<string, string> = {
  serviceDate: "진료일",
  department: "진료과",
  clinician: "진료자",
  appointmentId: "예약 ID (선택)",
  reason: "사유",
  plan: "보험 구분",
  reference: "보험 참조",
  code: "코드",
  label: "항목명",
  quantity: "수량",
  unitPrice: "단가",
  benefit: "보험부담 총액",
  nonCovered: "비급여 총액",
  targetId: "원본 요청 ID",
  amount: "금액",
  method: "결제 수단",
  diagnosis: "진단",
  documentRef: "문서 참조",
};
export function ClinicDesk({ patientId }: { patientId: string }) {
  const ko = useLocale() === "ko";
  const t = (kr: string, en: string) => (ko ? kr : en);
  const [open, setOpen] = useState(false);
  const [payerId, setPayerId] = useState("");
  const [chart, setChart] = useState<DeskChart>();
  const [visitId, setVisitId] = useState("");
  const [operation, setOperation] = useState<DeskOperation>("OPEN");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<"error" | "conflict">();
  const [printable, setPrintable] = useState<string>();
  const writable = privileges().split(/\s+/).includes("emr.desk.write");
  const visit = chart?.visits.find((v) => v.visitId === visitId);
  const actions: DeskOperation[] = visit ? deskActions(visit) : ["OPEN"];
  const charges = activeCharges(chart?.events ?? [], visitId);
  const payments = refundablePayments(chart?.events ?? [], visitId);
  const validTarget =
    operation === "PAYMENT"
      ? !!visit && Number(fields.amount) <= visit.balance
      : operation === "CHARGE"
        ? !!visit &&
          visit.insurance !== "UNSET" &&
          (visit.insurance !== "SELF" || fields.benefit === "0")
        : operation === "VOID"
          ? charges.some((e) => e.requestId === fields.targetId)
          : operation === "REFUND"
            ? payments.some(
                (p) =>
                  p.event.requestId === fields.targetId &&
                  Number(fields.amount) <= p.remaining,
              )
            : true;
  const submit = async (append: boolean) => {
    if (
      busy ||
      !payerId.trim() ||
      (append &&
        (!chart ||
          failure ||
          !writable ||
          !actions.includes(operation) ||
          !validDeskFields(operation, fields) ||
          !validTarget))
    )
      return;
    setBusy(true);
    setFailure(undefined);
    setPrintable(undefined);
    if (!append) {
      setChart(undefined);
      setVisitId("");
      setOperation("OPEN");
      setFields({});
    }
    try {
      const target =
        append && operation === "OPEN" ? crypto.randomUUID() : visitId;
      const result = await deskRequest(
        patientId,
        payerId.trim(),
        append && chart
          ? {
              visitId: target,
              expectedVersion: chart.version,
              requestId: crypto.randomUUID(),
              operation,
              fields: Object.fromEntries(
                deskFields[operation]
                  .filter((key) => fields[key]?.trim())
                  .map((key) => [key, fields[key]]),
              ),
            }
          : undefined,
      );
      setChart(result);
      setFields({});
      if (append && operation === "OPEN") {
        setVisitId(target);
        setOperation(
          deskActions(result.visits.find((v) => v.visitId === target)!)[0] ??
            "OPEN",
        );
      } else if (append) {
        const updated = result.visits.find((v) => v.visitId === visitId);
        if (updated) setOperation(deskActions(updated)[0] ?? "OPEN");
      }
    } catch (error) {
      setFailure(error instanceof DeskConflict ? "conflict" : "error");
    } finally {
      setBusy(false);
    }
  };
  const [snapshot, setSnapshot] = useState<DeskChart>();
  const statement = printable ? snapshot : undefined;
  const receiptVisit = statement?.visits.find((v) => v.visitId === printable);
  async function reprint(requestId: string, id: string) {
    if (busy) return;
    setBusy(true);
    setPrintable(undefined);
    try {
      const prior = await deskRequest(
        patientId,
        payerId.trim(),
        undefined,
        requestId,
      );
      if (
        !prior.visits.some((v) => v.visitId === id && v.receiptId === requestId)
      )
        throw Error();
      setSnapshot(prior);
      setPrintable(id);
    } catch {
      setFailure("error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="icon"
        title={t("원무 데스크", "Clinic desk")}
        aria-label={t("원무 데스크", "Clinic desk")}
        onClick={() => setOpen(true)}
      >
        <ReceiptText />
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          if (!next) {
            setSnapshot(undefined);
            setChart(undefined);
            setPrintable(undefined);
            setVisitId("");
            setPayerId("");
            setFields({});
            setFailure(undefined);
            setOperation("OPEN");
          }
          setOpen(next);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl print:static print:max-h-none print:translate-none print:overflow-visible">
          <DialogTitle>{t("원무 데스크", "Clinic desk")}</DialogTitle>
          <DialogDescription>
            {t(
              "명시적 조회·기록만 수행합니다. 실제 결제·환불·청구 전송은 없습니다. FHIR와 독립적입니다.",
              "Explicit reads and records only. No real payments, refunds or claim delivery. Independent of FHIR.",
            )}
          </DialogDescription>
          <p>
            {t("환자 ID", "Patient ID")}: {patientId}
          </p>
          <p className="text-sm">
            {t(
              "emr.desk.read / emr.desk.write 및 emr_patients, emr_payers 권한 범위가 필요합니다. 환자와 납부자를 별도로 확인하세요.",
              "Requires emr.desk.read / emr.desk.write and emr_patients, emr_payers authorization. Verify patient and payer separately.",
            )}
          </p>
          <label>
            {t("납부자 ID (직접 입력)", "Payer ID (explicit entry)")}
            <Input
              value={payerId}
              disabled={busy}
              autoComplete="off"
              onChange={(e) => {
                setPayerId(e.target.value);
                setChart(undefined);
                setVisitId("");
                setOperation("OPEN");
                setFields({});
                setFailure(undefined);
                setPrintable(undefined);
              }}
            />
          </label>
          <Button
            disabled={busy || !payerId.trim()}
            variant="outline"
            onClick={() => void submit(false)}
          >
            {t("데스크 조회 / 수동 새로고침", "Read desk / manual refresh")}
          </Button>
          {busy && <p role="status">{t("처리 중", "Working")}</p>}
          {failure && (
            <p role="alert">
              {failure === "conflict"
                ? t(
                    "409 버전 충돌. 수동 새로고침 후 다시 입력하세요.",
                    "409 version conflict. Refresh manually and re-enter.",
                  )
                : t(
                    "요청 실패. 결과가 불확실하므로 수동 새로고침하세요. 자동 재시도하지 않습니다.",
                    "Request failed; outcome may be uncertain. Refresh manually. No automatic retry.",
                  )}
            </p>
          )}
          {chart && (
            <>
              <p>
                {t("버전", "Version")}: {chart.version} · KRW
              </p>
              <details>
                <summary>
                  {t(
                    "진료일별 미수금 및 수납일별 대사",
                    "Daily charges and collections",
                  )}
                </summary>
                {chart.days?.map((day) => (
                  <div
                    key={day.date}
                    className="border-b py-2 text-sm tabular-nums"
                  >
                    <strong>{day.date} · KRW</strong>
                    <p>
                      {t(
                        "진료일 기준 총액 / 보험부담 / 환자부담 / 미수",
                        "Service date gross / benefit / patient due / balance",
                      )}{" "}
                      ·{" "}
                      {[
                        day.gross,
                        day.benefit,
                        day.patientDue,
                        day.balance,
                      ].join(" / ")}
                    </p>
                    <p>
                      {t("수납일 기준 순수납", "Net collections")} (KST) ·{" "}
                      {Object.entries(day.netByMethod)
                        .map(([method, amount]) => method + " " + amount)
                        .join(" · ") || "—"}
                    </p>
                  </div>
                ))}
              </details>
              <label>
                {t("진료 선택", "Visit")}
                <select
                  className="w-full rounded border p-2"
                  value={visitId}
                  disabled={busy}
                  onChange={(e) => {
                    const id = e.target.value;
                    setVisitId(id);
                    setOperation(
                      id
                        ? (deskActions(
                            chart.visits.find((v) => v.visitId === id)!,
                          )[0] ?? "OPEN")
                        : "OPEN",
                    );
                    setFields({});
                    setPrintable(undefined);
                  }}
                >
                  <option value="">{t("새 접수", "New visit")}</option>
                  {chart.visits.map((v) => (
                    <option key={v.visitId} value={v.visitId}>
                      {v.serviceDate} · {v.stage} · {v.visitId}
                    </option>
                  ))}
                </select>
              </label>
              {visit && (
                <>
                  <p>
                    {visit.stage} · {visit.insurance || "UNSET"} ·{" "}
                    {visit.claim || "NONE"}
                  </p>
                  <dl className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ["총액 / Gross", visit.gross],
                        ["보험부담 / Benefit", visit.benefit],
                        ["비급여 / Non-covered", visit.nonCovered],
                        ["본인부담 / Patient due", visit.patientDue],
                        ["수납 / Paid", visit.paid],
                        ["잔액 / Balance", visit.balance],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value.toLocaleString()} KRW</dd>
                      </div>
                    ))}
                  </dl>
                  {visit.receiptId && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setSnapshot(chart);
                        setPrintable(visitId);
                      }}
                    >
                      {t("내부 영수증 보기", "View internal receipt")}
                    </Button>
                  )}
                </>
              )}
              <fieldset
                disabled={busy || !writable || !!failure}
                className="grid gap-3"
              >
                <legend>{t("기록 작업", "Record operation")}</legend>
                <label>
                  {t("작업", "Operation")}
                  <select
                    className="w-full rounded border p-2"
                    value={operation}
                    onChange={(e) => {
                      setOperation(e.target.value as DeskOperation);
                      setFields({});
                    }}
                  >
                    {actions.map((action) => (
                      <option key={action} value={action}>
                        {labels[action][ko ? 0 : 1]} ({action})
                      </option>
                    ))}
                  </select>
                </label>
                {actions.includes(operation) &&
                  deskFields[operation].map((key) => (
                    <label key={key}>
                      {ko ? fieldLabels[key] : key}
                      {key === "targetId" ? (
                        <select
                          className="w-full rounded border p-2"
                          value={fields[key] ?? ""}
                          onChange={(e) =>
                            setFields({ ...fields, [key]: e.target.value })
                          }
                        >
                          <option value="">—</option>
                          {(operation === "VOID"
                            ? charges.map((e) => ({
                                id: e.requestId,
                                label: e.fields.label,
                              }))
                            : payments.map((p) => ({
                                id: p.event.requestId,
                                label: `${p.remaining} KRW`,
                              }))
                          ).map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label} · {item.id}
                            </option>
                          ))}
                        </select>
                      ) : key === "plan" || key === "method" ? (
                        <select
                          className="w-full rounded border p-2"
                          value={fields[key] ?? ""}
                          onChange={(e) =>
                            setFields({ ...fields, [key]: e.target.value })
                          }
                        >
                          <option value="">—</option>
                          {(key === "plan"
                            ? ["NHIS", "MEDICAL_AID", "PRIVATE", "SELF"]
                            : ["CASH", "CARD", "TRANSFER"]
                          ).map((value) => (
                            <option key={value}>{value}</option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          type={key === "serviceDate" ? "date" : "text"}
                          autoComplete="off"
                          value={fields[key] ?? ""}
                          onChange={(e) =>
                            setFields({ ...fields, [key]: e.target.value })
                          }
                        />
                      )}
                    </label>
                  ))}
                {operation === "CHARGE" &&
                  validDeskFields(operation, fields) && (
                    <p>
                      {t("총액 / 급여 본인부담", "Gross / copay")}:{" "}
                      {Number(fields.quantity) * Number(fields.unitPrice)} /{" "}
                      {Number(fields.quantity) * Number(fields.unitPrice) -
                        Number(fields.benefit) -
                        Number(fields.nonCovered)}{" "}
                      KRW
                    </p>
                  )}
                <Button
                  disabled={
                    !actions.includes(operation) ||
                    !validDeskFields(operation, fields) ||
                    !validTarget
                  }
                  onClick={() => void submit(true)}
                >
                  {t("서버에 기록", "Record on server")}
                </Button>
              </fieldset>
              {!writable && <p>{t("읽기 전용", "Read only")}</p>}
              <details>
                <summary>{t("이벤트 이력", "Event history")}</summary>
                {chart.events
                  .filter((e) => !visitId || e.visitId === visitId)
                  .map((e) => (
                    <div key={e.requestId} className="border-b py-2">
                      <p>
                        #{e.version} {e.operation} · {e.actor} · {e.recordedAt}
                      </p>
                      <p>{e.requestId}</p>
                      {e.operation === "RECEIPT" && (
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => void reprint(e.requestId, e.visitId)}
                        >
                          {t("발행 당시 명세서", "Statement as issued")}
                        </Button>
                      )}
                      <dl>
                        {Object.entries(e.fields).map(([key, value]) => (
                          <div key={key}>
                            <dt>{key}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
              </details>
            </>
          )}
          {receiptVisit && statement && (
            <section
              aria-label={t("내부 영수증", "Internal receipt")}
              className="rounded border p-4"
            >
              <style>{`@media print { body > * { visibility: hidden; } [data-desk-receipt], [data-desk-receipt] * { visibility: visible; } [data-desk-receipt] { position: absolute; inset: 0; background: white; color: black; } }`}</style>
              <div data-desk-receipt>
                <h2>
                  {t(
                    "내부 수납 명세서 — 청구 전송용 아님",
                    "Internal paid statement — not a submitted claim",
                  )}
                </h2>
                <p>
                  {t("발행 시점 기준", "As issued")} · {receiptVisit.receiptId}
                </p>
                <p>
                  {patientId} / {statement.payerId} / {receiptVisit.serviceDate}{" "}
                  / {receiptVisit.visitId}
                </p>
                <table className="w-full text-left">
                  <thead>
                    <tr>
                      {[
                        "항목 / Item",
                        "수량 / Qty",
                        "단가 / Unit",
                        "총액 / Gross",
                        "보험부담 / Benefit",
                        "비급여 / Non-covered",
                      ].map((s) => (
                        <th key={s}>{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeCharges(statement.events, receiptVisit.visitId).map(
                      (e) => (
                        <tr key={e.requestId}>
                          <td>
                            {e.fields.code} {e.fields.label}
                          </td>
                          <td>{e.fields.quantity}</td>
                          <td>{e.fields.unitPrice}</td>
                          <td>
                            {Number(e.fields.quantity) *
                              Number(e.fields.unitPrice)}
                          </td>
                          <td>{e.fields.benefit}</td>
                          <td>{e.fields.nonCovered}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
                <p>
                  KRW · {t("총액", "Gross")}: {receiptVisit.gross} ·{" "}
                  {t("보험부담", "Benefit")}: {receiptVisit.benefit} ·{" "}
                  {t("비급여", "Non-covered")}: {receiptVisit.nonCovered} ·{" "}
                  {t("환자부담", "Patient due")}: {receiptVisit.patientDue} ·{" "}
                  {t("수납", "Paid")}: {receiptVisit.paid} ·{" "}
                  {t("잔액", "Balance")}: {receiptVisit.balance}
                </p>
              </div>
              <Button variant="outline" onClick={() => window.print()}>
                {t("인쇄", "Print")}
              </Button>
            </section>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
