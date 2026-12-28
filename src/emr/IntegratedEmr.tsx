import { ClinicRecords } from "./ClinicRecords";
import { Textarea } from "@/components/ui/textarea";
import { Database } from "lucide-react";
import { privileges } from "@/auth/session";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useLocale } from "@/i18n";
import { emrRequest, EmrConflict } from "./integrated";
import {
  currentFields,
  createFields,
  customFields,
  emrKinds,
  needsNote,
  transitions,
  validFields,
  type EmrChart,
  type EmrKind,
} from "./integratedModel";

export function IntegratedEmr({ patientId }: { patientId: string }) {
  const locale = useLocale();
  const t = (ko: string, en: string) => (locale === "ko" ? ko : en);
  const writable = privileges().split(/\s+/).includes("emr.write");
  const [open, setOpen] = useState(false);
  const [chart, setChart] = useState<EmrChart>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<"error" | "conflict">();
  const [kind, setKind] = useState<EmrKind>("PATIENT");
  const [recordId, setRecordId] = useState("");
  const [action, setAction] = useState("CREATE");
  const [fields, setFields] = useState<Record<string, string>>({});
  const records = new Map<string, NonNullable<EmrChart["events"]>>();
  for (const event of chart?.events ?? [])
    records.set(event.recordId, [
      ...(records.get(event.recordId) ?? []),
      event,
    ]);
  const selected = records.get(recordId);
  const actions = selected ? transitions(selected) : [];
  const effectiveKind = selected?.[0].kind ?? kind;
  const keys =
    action === "CREATE"
      ? createFields(kind)
      : action === "RESCHEDULE"
        ? ["start", "clinician"]
        : needsNote(action)
          ? ["note"]
          : [];
  const extra =
    effectiveKind === "CUSTOM" && action === "CREATE"
      ? customFields(fields._extra)
      : {};
  const reset = () => {
    setRecordId("");
    setAction("CREATE");
    setFields({});
  };
  const read = async () => {
    setBusy(true);
    setFailure(undefined);
    setChart(undefined);
    reset();
    try {
      setChart(await emrRequest(patientId));
    } catch {
      setFailure("error");
    } finally {
      setBusy(false);
    }
  };
  const append = async () => {
    if (
      !chart ||
      !extra ||
      busy ||
      failure ||
      !validFields(effectiveKind, action, fields)
    )
      return;
    setBusy(true);
    try {
      // Never retry an uncertain append automatically. A manual read is required.
      const result = await emrRequest(patientId, {
        expectedVersion: chart.version,
        requestId: crypto.randomUUID(),
        recordId: recordId || crypto.randomUUID(),
        kind: effectiveKind,
        action,
        fields: {
          ...extra,
          ...Object.fromEntries(
            keys
              .filter((key) => fields[key]?.trim())
              .map((key) => [key, fields[key]]),
          ),
        },
      });
      setChart(result);
      reset();
    } catch (error) {
      setFailure(error instanceof EmrConflict ? "conflict" : "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button
        variant="outline"
        size="icon"
        title={t("통합 EMR 서버", "Integrated EMR server")}
        aria-label={t("통합 EMR 서버", "Integrated EMR server")}
        onClick={() => setOpen(true)}
      >
        <Database />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogTitle>
            {t("통합 EMR 서버", "Integrated EMR server")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "비 FHIR 차트 · 명시적 조회 및 저장만 수행합니다. 청구 및 외부 전송은 없습니다.",
              "Non-FHIR chart · explicit reads and saves only. No billing or external transmission.",
            )}
          </DialogDescription>
          <p>
            {t("선택한 환자 ID", "Selected patient ID")}:{" "}
            <strong>{patientId}</strong>
          </p>
          <p className="text-sm text-muted-foreground">
            {t(
              "조회는 emr.read, 저장은 emr.write 권한이 추가로 필요합니다.",
              "Reading requires emr.read. Saving also requires emr.write.",
            )}
          </p>
          <ClinicRecords key={patientId} patientId={patientId} />
          <Button variant="outline" disabled={busy} onClick={() => void read()}>
            {t("서버 차트 조회 / 새로고침", "Read / refresh server chart")}
          </Button>
          {busy && <p role="status">{t("처리 중", "Working")}</p>}
          {failure && (
            <p role="alert">
              {failure === "conflict"
                ? t(
                    "차트 버전 충돌입니다. 수동으로 새로고침한 후 다시 입력하세요.",
                    "Chart version conflict. Refresh manually and re-enter your changes.",
                  )
                : t(
                    "요청을 완료할 수 없습니다. 수동으로 새로고침하세요.",
                    "Could not complete the request. Refresh manually.",
                  )}
            </p>
          )}
          {chart && (
            <>
              <h3 className="font-semibold">
                {t("서버 차트", "Server chart")} · {t("버전", "Version")}{" "}
                {chart.version}
              </h3>
              {!records.size && <p>{t("기록 없음", "No records")}</p>}
              <ul className="space-y-2">
                {[...records].map(([id, events]) => (
                  <li key={id} className="rounded-md border p-3">
                    <strong>{currentFields(events).title || id}</strong> ·{" "}
                    {events[0].kind} · {events.at(-1)?.action}
                    <dl>
                      {Object.entries(currentFields(events)).map(
                        ([key, value]) => (
                          <div key={key}>
                            <dt className="text-sm text-muted-foreground">
                              {key}
                            </dt>
                            <dd className="whitespace-pre-wrap break-words">
                              {value}
                            </dd>
                          </div>
                        ),
                      )}
                    </dl>
                  </li>
                ))}
              </ul>
              <form
                className="grid gap-3 rounded-md border p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void append();
                }}
              >
                <h3 className="font-semibold">
                  {t("서버 기록 저장", "Save server record")}
                </h3>
                <fieldset
                  disabled={!writable || busy || !!failure}
                  className="grid gap-3"
                >
                  <label>
                    {t("기록", "Record")}
                    <select
                      className="w-full rounded-md border bg-background p-2"
                      value={recordId}
                      onChange={(event) => {
                        const id = event.target.value;
                        setRecordId(id);
                        setAction(
                          id
                            ? (transitions(records.get(id) ?? [])[0] ?? "")
                            : "CREATE",
                        );
                        setFields({});
                      }}
                    >
                      <option value="">{t("새 기록", "New record")}</option>
                      {[...records].map(([id, events]) => (
                        <option key={id} value={id}>
                          {currentFields(events).title || id} · {events[0].kind}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!recordId && (
                    <label>
                      {t("종류", "Kind")}
                      <select
                        className="w-full rounded-md border bg-background p-2"
                        value={kind}
                        onChange={(event) => {
                          setKind(event.target.value as EmrKind);
                          setFields({});
                        }}
                      >
                        {emrKinds.map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {recordId && (
                    <label>
                      {t("동작", "Action")}
                      <select
                        className="w-full rounded-md border bg-background p-2"
                        value={action}
                        onChange={(event) => {
                          setAction(event.target.value);
                          setFields({});
                        }}
                      >
                        {!actions.length && (
                          <option value="">
                            {t("가능한 동작 없음", "No available actions")}
                          </option>
                        )}
                        {actions.map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {keys.map((key) => (
                    <label key={key}>
                      {key}
                      {key === "note" && action === "CREATE"
                        ? t(" (선택)", " (optional)")
                        : " *"}
                      <Input
                        required={key !== "note" || action !== "CREATE"}
                        value={fields[key] ?? ""}
                        placeholder={
                          key === "start"
                            ? "2026-12-28T09:00:00Z"
                            : key === "reviewed"
                              ? "true"
                              : undefined
                        }
                        onChange={(event) =>
                          setFields((old) => ({
                            ...old,
                            [key]: event.target.value,
                          }))
                        }
                      />
                    </label>
                  ))}
                  {effectiveKind === "CUSTOM" && action === "CREATE" && (
                    <label>
                      {t(
                        "추가 필드 (문자열 JSON 객체)",
                        "Additional fields (JSON string map)",
                      )}
                      <Textarea
                        value={fields._extra ?? ""}
                        aria-invalid={!extra}
                        placeholder='{"unitCode":"A1"}'
                        onChange={(e) =>
                          setFields({ ...fields, _extra: e.target.value })
                        }
                      />
                      {!extra && (
                        <span role="alert">
                          {t(
                            "필드 이름과 문자열 값을 확인하세요.",
                            "Check field names and string values.",
                          )}
                        </span>
                      )}
                    </label>
                  )}
                  <Button
                    type="submit"
                    disabled={
                      !extra ||
                      !action ||
                      !validFields(effectiveKind, action, fields)
                    }
                  >
                    {t("서버에 저장", "Save to server")}
                  </Button>
                </fieldset>
              </form>
              <h3 className="font-semibold">{t("변경 이력", "History")}</h3>
              <ol className="space-y-2">
                {chart.events.map((event) => (
                  <li key={event.version} className="rounded-md border p-3">
                    <p>
                      v{event.version} · {event.kind} · {event.action}
                    </p>
                    <p>
                      {event.actor} · {event.recordedAt}
                    </p>
                    <p className="break-all text-sm text-muted-foreground">
                      {event.recordId} · {event.requestId}
                    </p>
                    {Object.entries(event.fields).map(([key, value]) => (
                      <p className="whitespace-pre-wrap break-words" key={key}>
                        {key}: {value}
                      </p>
                    ))}
                  </li>
                ))}
              </ol>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
