import { BodyRevisions } from "./BodyRevisions";
import { revisionPage, type RevisionPage } from "./bodyRevisionModel";
import { pageRequest } from "./paging";
import { resolveRecord, sameMeasurement } from "./bodyIdentity";
import { ReportHistory } from "./ReportHistory";
import { priorReports, validReferences } from "./reportHistoryModel";
import { EvidencePreview } from "./FramePreview";
import { validatePreview, validatePreviewRequest } from "./framePreviewModel";
import { screeningQuery, validateScreening } from "./screeningResult";
import { hasCurrentNotification } from "./reportNotifications";
import { currentReceipt, acceptsChange, validAddenda } from "./reportAddenda";
import { canPublish, acceptedPublication } from "./reportPublication";
import { ChartPager } from "./ChartPager";
import type { PageTarget, PageLinks } from "./paging";
import { localMinute, measurementTime } from "./trends/measurementTime";
import {
  readPanels,
  readImaging,
  readStudyPage,
  readReportPage,
  currentPanel,
  currentReport,
} from "./clinicCollections";
import { FollowUps } from "./FollowUps";
import { applyChange, validateList } from "./followUpModel";
import type { FollowUpList, ScreeningResult } from "./clinic_pb";
import { ReportFindings, validFindings } from "./ReportFindings";
import { BodyTrends, targetKeys, validTarget } from "./trends/BodyTrends";
import { ClinicViewer } from "./ClinicViewer";
import { create, equals } from "@bufbuild/protobuf";
import {
  FramePreviewQuerySchema,
  type FramePreview,
  BodyInputSchema,
  ReportInputSchema,
  AttachmentQuerySchema,
  BodyValueSchema,
  FindingSchema,
} from "./clinic_pb";
import { useEffect, useMemo, useRef, useState } from "react";
import { Code, ConnectError } from "@connectrpc/connect";
import { allowed, privileges, accessToken, unauthorized } from "@/auth/session";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLocale } from "@/i18n";
import {
  clinicClients,
  check,
  owned,
  metrics,
  units,
  validValues,
} from "./clinicRpc";
import {
  Annotation_Review as Review,
  Report_Status as Status,
  BodyValue_Metric as Metric,
  BodyValue_Region as Region,
  type BodyPanel,
  type Study,
  type StudyDetail,
  NotificationSchema,
  type Report,
} from "./clinic_pb";

type Client = ReturnType<typeof clinicClients>;
export function ClinicRecords({ patientId }: { patientId: string }) {
  const ko = useLocale() === "ko",
    t = (a: string, b: string) => (ko ? a : b);
  const [mode, setMode] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [blocked, setBlocked] = useState<number[]>([]);
  const [screening, setScreening] = useState<ScreeningResult>();
  const [follow, setFollow] = useState<FollowUpList>();
  const [stalePage, setStalePage] = useState(false);
  const [links, setLinks] = useState<PageLinks>();
  const [visible, setVisible] = useState(30);
  const [revisions, setRevisions] = useState<RevisionPage>();
  const [panels, setPanels] = useState<BodyPanel[]>([]),
    [panel, setPanel] = useState<BodyPanel>();
  const targetLabels = ko
    ? ["목표 체중", "체중 조절량", "지방 조절량", "근육 조절량"]
    : [
        "Target weight",
        "Weight adjustment",
        "Fat adjustment",
        "Muscle adjustment",
      ];
  const [targets, setTargets] = useState<string[]>(["", "", "", ""]);
  const [values, setValues] = useState<Record<string, string>>({}),
    [time, setTime] = useState(localMinute),
    [device, setDevice] = useState(""),
    [source, setSource] = useState("manual"),
    [testId, setTestId] = useState(""),
    [match, setMatch] = useState<BodyPanel>();
  const [studyLinks, setStudyLinks] = useState<PageLinks>();
  const [reportLinks, setReportLinks] = useState<PageLinks>();
  const [studies, setStudies] = useState<Study[]>([]),
    [detail, setDetail] = useState<StudyDetail>(),
    [label, setLabel] = useState("");
  const [reports, setReports] = useState<Report[]>([]),
    [history, setHistory] = useState<Report[]>(),
    [report, setReport] = useState<Report>();
  const [pdf, setPdf] = useState<File>();
  const [retained, setRetained] = useState<string[]>([]);
  const [preview, setPreview] = useState<FramePreview>();
  const [findings, setFindings] = useState([create(FindingSchema)]),
    [recommendation, setRecommendation] = useState(""),
    [impression, setImpression] = useState(""),
    [reason, setReason] = useState(""),
    [addendum, setAddendum] = useState(""),
    [reportReason, setReportReason] = useState(""),
    [recipient, setRecipient] = useState(""),
    [channel, setChannel] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const writable =
    privileges().split(/\s+/).includes("emr.write") && !blocked.includes(mode);
  const revision = (version = 0) => ({
    patientId,
    requestId: crypto.randomUUID(),
    expectedVersion: version,
    reason: "",
  });
  async function run(write: boolean, work: (c: Client) => Promise<void>) {
    if (active.current) return;
    let token;
    try {
      token = accessToken("emr");
    } catch {
      setError(t("다시 로그인하세요", "Sign in again"));
      return;
    }
    if (
      !token ||
      !privileges().split(/\s+/).includes("emr.read") ||
      (write && !writable)
    ) {
      setError(t("권한이 없습니다", "Access denied"));
      return;
    }
    const ctrl = (active.current = new AbortController());
    setBusy(true);
    setError("");
    try {
      await work(
        clinicClients(location.origin + "/api/emr/v1", token, ctrl.signal),
      );
    } catch (e) {
      if (ctrl.signal.aborted) return;
      ctrl.abort();
      const code = ConnectError.from(e).code;
      if (code === Code.Unauthenticated) unauthorized(token);
      if (write) setBlocked((list) => [...list, mode]);
      setError(
        code === Code.Aborted
          ? t(
              "버전 충돌. 새로 조회하고 입력을 대조하세요.",
              "Conflict. Refresh and compare edits.",
            )
          : code === Code.PermissionDenied
            ? t("권한이 없습니다", "Access denied")
            : t(
                "처리 결과를 확인할 수 없습니다. 다시 조회하세요.",
                "Request unsuccessful. Refresh to verify.",
              ),
      );
    } finally {
      active.current = null;
      setBusy(false);
    }
  }
  function load(next: number, target?: PageTarget) {
    void run(false, async (c) => {
      const q = { patientId };
      setScreening(undefined);
      setRevisions(undefined);
      if (next === 3) {
        setFollow(
          validateList(await c.follow.listFollowUps(q, c.options), patientId),
        );
      } else if (next === 1) {
        const result = await readPanels(c, patientId, target);
        c.options.signal.throwIfAborted();
        setMatch(undefined);
        setPanels(result.panels);
        setLinks(result.links);
        setStalePage(false);
        setVisible(30);
      } else {
        const [page, worklist] = await Promise.all([
          readStudyPage(c, patientId, target),
          !target && uid ? readReportPage(c, patientId, uid) : undefined,
        ]);
        c.options.signal.throwIfAborted();
        setStudies(page.studies);
        setStudyLinks(page.links);
        if (worklist) replaceWorklist(worklist);
      }
      setMode(next);
      if (!target) setBlocked((list) => list.filter((m) => m !== next));
    });
  }
  function loadRevisions(current: BodyPanel, target?: PageTarget) {
    void run(false, async (c) => {
      setRevisions(undefined);
      check(
        current.patientId === patientId &&
          (!target || target.patientId === patientId),
      );
      const reply = await c.body.listRevisions(
        {
          patientId,
          panelId: current.panelId,
          expectedVersion: current.version,
          page: pageRequest(target),
        },
        c.options,
      );
      c.options.signal.throwIfAborted();
      setRevisions(revisionPage(reply, current, target, revisions));
    });
  }
  function edit(p?: BodyPanel, matched = false) {
    setRevisions(undefined);
    if (!matched) setMatch(undefined);
    setSource(p?.input?.source || "manual");
    setTestId(p?.input?.testId ?? "");
    setPanel(p);
    setTargets(targetKeys.map((k) => p?.input?.[k] ?? ""));
    setTime(p?.input?.measuredAt || localMinute());
    setDevice(p?.input?.deviceId ?? "");
    setReason("");
    setValues(
      Object.fromEntries(
        p?.input?.values.map((v) => [
          v.metric + "-" + v.region,
          v.decimalValue,
        ]) ?? [],
      ),
    );
  }
  const fields = Object.entries(values)
    .filter(([, v]) => v.trim())
    .map(([key, decimalValue]) => {
      const [metric, region] = key.split("-").map(Number);
      return { metric, region, decimalValue, unit: units[metric] };
    });
  const keyed = !panel && !!testId.trim();
  const invalidKey =
    !panel &&
    ((!!testId && (!testId.trim() || !device.trim() || !source.trim())) ||
      (!testId && source.trim() !== "manual"));
  const obsoletePanel = panel !== match && !currentPanel(panel, panels);
  const measuredAt = panel?.input?.measuredAt ?? measurementTime(time);
  function saveBody(remove = false) {
    if (obsoletePanel || invalidKey || (!remove && !measuredAt)) return;
    void run(true, async (c) => {
      const cmd = {
        revision: {
          ...revision(panel?.version),
          reason: panel ? reason.trim() : "",
        },
        panelId: panel?.panelId,
        input: remove
          ? undefined
          : {
              ...(panel?.input ?? create(BodyInputSchema)),
              ...Object.fromEntries(
                targetKeys.map((k, i) => [k, targets[i] || undefined]),
              ),
              source: panel?.input?.source ?? source.trim(),
              testId: panel?.input?.testId ?? testId.trim(),
              measuredAt,
              deviceId: panel?.input?.deviceId ?? device.trim(),
              values: fields.map((v) => create(BodyValueSchema, v)),
            },
      };
      let p: BodyPanel;
      if (keyed && cmd.input) {
        const result = resolveRecord(
          await c.body.recordOrMatch(cmd, c.options),
          patientId,
          cmd.revision.requestId,
          cmd.input,
        );
        c.options.signal.throwIfAborted();
        if (result.existing) {
          const local = panels.find((x) => x.panelId === result.panel.panelId);
          check(!local || local.version <= result.panel.version);
          setMatch(result.panel);
          return;
        }
        p = result.panel;
      } else {
        p = await (
          remove ? c.body.void : panel ? c.body.correct : c.body.record
        )(cmd, c.options);
        if (panel?.input?.testId && cmd.input)
          check(p.input && sameMeasurement(p.input, cmd.input));
      }
      owned(patientId, [p]);
      check(
        p.panelId &&
          (!panel || p.panelId === panel.panelId) &&
          p.version > (panel?.version ?? 0) &&
          p.voided === remove &&
          p.input &&
          validValues(p.input.values),
      );
      if (links?.previous || links?.next) setStalePage(true);
      setLinks(undefined);
      setPanels([p, ...panels.filter((x) => x.panelId !== p.panelId)]);
      edit();
    });
  }
  function selectReport(r?: Report) {
    setPreview(undefined);
    setReport(r);
    setPdf(undefined);
    setRetained(r?.input?.attachmentRefs ?? []);
    setFindings(
      r?.input?.findings.length ? r.input.findings : [create(FindingSchema)],
    );
    setRecommendation(r?.input?.recommendation ?? "");
    setImpression(r?.input?.impression ?? "");
    setReportReason("");
    setAddendum("");
    setHistory(undefined);
    setRecipient("");
    setChannel("");
  }
  const uid = detail?.study?.studyUid;
  const viewer = useMemo(
    () =>
      uid && detail ? (
        <ClinicViewer
          key={uid}
          uid={uid}
          frames={[
            ...detail.keyImages,
            ...findings.flatMap((f) => f.frames),
            ...detail.annotations.flatMap((a) =>
              a.input?.frame ? [a.input.frame] : [],
            ),
          ]}
        />
      ) : null,
    [uid, detail, findings],
  );
  const statusName = (status: Status) =>
    ko
      ? (["상태 미확인", "초안", "예비 판독", "확정", "정정", "오류 등록"][
          status
        ] ?? "상태 미확인")
      : (Status[status] ?? "UNKNOWN");
  const published =
    report?.status === Status.FINAL || report?.status === Status.AMENDED;
  const stale = !currentReport(report, reports);
  const originalFindings = report?.input?.findings.length
    ? report.input.findings
    : [create(FindingSchema)];
  const dirty =
    !!pdf ||
    retained.length !== (report?.input?.attachmentRefs.length ?? 0) ||
    findings.length !== originalFindings.length ||
    findings.some((v, i) => !equals(FindingSchema, v, originalFindings[i])) ||
    recommendation !== (report?.input?.recommendation ?? "") ||
    impression !== (report?.input?.impression ?? "");
  const canAppend =
    published &&
    reports.some(
      (r) =>
        r.reportId === report?.reportId &&
        r.canAppendAddendum &&
        validAddenda(r),
    );
  const appendReady =
    writable &&
    canAppend &&
    !dirty &&
    !stale &&
    !!addendum.trim() &&
    !reportReason &&
    !recipient &&
    !channel;
  function discardEdits(changeStudy = false) {
    return (
      !(
        dirty ||
        addendum ||
        reportReason ||
        recipient ||
        channel ||
        (changeStudy && label)
      ) ||
      window.confirm(
        t(
          "저장하지 않은 입력을 버리고 전환할까요?",
          "Discard unsaved changes and switch?",
        ),
      )
    );
  }
  function replaceWorklist(page: Awaited<ReturnType<typeof readReportPage>>) {
    setReports(page.reports);
    setReportLinks(page.links);
  }
  function loadReports(target?: PageTarget) {
    if (!uid) return;
    void run(false, async (c) => {
      const page = await readReportPage(c, patientId, uid, target);
      c.options.signal.throwIfAborted();
      replaceWorklist(page);
    });
  }
  function update(
    op:
      | "saveDraft"
      | "publishPreliminary"
      | "issue"
      | "appendAddendum"
      | "amend"
      | "acknowledge"
      | "recordNotification",
  ) {
    if (op === "appendAddendum" ? !appendReady : !!addendum) return;
    if (
      (op === "publishPreliminary" || op === "issue") &&
      (!writable || !canPublish(op, report, reports, dirty))
    )
      return;
    void run(true, async (c) => {
      check(uid);

      const input =
        op === "saveDraft" || op === "amend"
          ? {
              ...(report?.input ?? create(ReportInputSchema)),
              studyUid: uid,
              visitId: detail?.study?.visitId ?? "",
              orderId: detail?.study?.orderId ?? "",
              impression,
              recommendation,
              findings,
              attachmentRefs: retained,
            }
          : undefined;
      const rev = revision(report?.version);
      const notification =
        op === "recordNotification"
          ? create(NotificationSchema, {
              recipient: recipient.trim(),
              channel: channel.trim(),
              sentAt: new Date().toISOString(),
              contentVersion: report?.contentVersion,
              requestId: rev.requestId,
            })
          : undefined;
      const newPdf =
        input && pdf ? new Uint8Array(await pdf.arrayBuffer()) : undefined;
      if (newPdf) check(validPDF(newPdf));
      const r = await c.reports[op](
        {
          revision: {
            ...rev,
            reason: op === "amend" ? reportReason.trim() : "",
          },
          reportId: report?.reportId,
          addendumText: op === "appendAddendum" ? addendum.trim() : "",
          acknowledgeVersion:
            op === "acknowledge"
              ? report?.contentVersion || report?.version
              : 0,
          input,
          newPdf,
          notification,
        },
        c.options,
      );
      owned(patientId, [r]);
      if (op === "publishPreliminary" || op === "issue")
        check(report && acceptedPublication(op, report, r));
      else if (op === "saveDraft") check(r.status === Status.DRAFT);
      else
        check(report && acceptsChange(report, r, op, addendum, notification));
      check(
        r.input?.studyUid === uid &&
          r.reportId &&
          (!report || r.reportId === report.reportId) &&
          r.version >= (report?.version ?? 1),
      );
      {
        const refs = r.input.attachmentRefs;
        if (op === "amend")
          check(
            input &&
              r.reason === reportReason.trim() &&
              equals(ReportInputSchema, r.input, {
                ...input,
                attachmentRefs: refs,
              }),
          );
        check(
          validReferences(refs) &&
            retained.every((v, i) => refs[i] === v) &&
            refs.length === retained.length + (newPdf ? 1 : 0),
        );
        if (newPdf)
          check(
            r.pdfRequestId === rev.requestId &&
              !report?.input?.attachmentRefs.includes(refs.at(-1)!),
          );
      }
      setReportLinks(undefined);
      setReports([r, ...reports.filter((x) => x.reportId !== r.reportId)]);
      selectReport(r);
    });
  }
  function validPDF(data: Uint8Array) {
    return (
      data.length <= 3 * 1024 * 1024 &&
      new TextDecoder().decode(data.slice(0, 5)) === "%PDF-"
    );
  }
  function contacts(row: Report) {
    return row.notifications.map((n, i) => (
      <p key={i}>
        {n.contentVersion
          ? "v" + n.contentVersion
          : t("버전 미상", "Unknown version")}{" "}
        · {n.recipient} · {n.channel} · {n.sentAt}
      </p>
    ));
  }
  function attachments(row: Report, editing = false) {
    return row.input?.attachmentRefs.map((ref, i) => (
      <span key={i} className="flex gap-3 items-center">
        <Button
          variant="outline"
          onClick={() =>
            void run(false, async (c) => {
              check(
                uid &&
                  row.input?.studyUid === uid &&
                  row.patientId === patientId &&
                  ref &&
                  row.version,
              );
              const q = create(AttachmentQuerySchema, {
                patientId,
                studyUid: uid,
                reportId: row.reportId,
                version: row.version,
                attachmentRef: ref,
              });
              const r = await c.reports.readAttachment(q, c.options);
              c.options.signal.throwIfAborted();
              check(
                r.identity &&
                  equals(AttachmentQuerySchema, q, r.identity) &&
                  validPDF(r.pdf),
              );
              const link = document.createElement("a");
              const url = URL.createObjectURL(
                new Blob([new Uint8Array(r.pdf)], { type: "application/pdf" }),
              );
              link.href = url;
              link.download = "Report-v" + row.version + "-" + (i + 1) + ".pdf";
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 30000);
            })
          }
        >
          PDF v{row.version} · {i + 1}
        </Button>
        {editing && (
          <label>
            <input
              type="checkbox"
              checked={retained.includes(ref)}
              onChange={(e) =>
                setRetained(
                  row.input!.attachmentRefs.filter((v) =>
                    v === ref ? e.target.checked : retained.includes(v),
                  ),
                )
              }
            />
            {t("다음 버전에 유지", "Keep in next version")}
          </label>
        )}
      </span>
    ));
  }
  const metricName = (n: number) => (ko ? metrics[n] : Metric[n]);
  const regionName = (n: number) =>
    n
      ? ko
        ? ["", "오른팔", "왼팔", "몸통", "오른다리", "왼다리"][n]
        : Region[n]
      : "";
  return (
    <fieldset disabled={busy} className="grid gap-3">
      <div className="flex flex-wrap gap-2">
        {[
          t("체성분 조회", "Body composition"),
          t("영상 및 판독 조회", "Imaging and reports"),
          t("재검 추적", "Follow-ups"),
        ].map((title, i) => (
          <Button key={title} variant="outline" onClick={() => load(i + 1)}>
            {title}
          </Button>
        ))}
        {mode > 0 && (
          <Button variant="ghost" onClick={() => setMode(0)}>
            {t("접기", "Collapse")}
          </Button>
        )}
      </div>
      {busy && <p role="status">{t("조회 및 저장 중", "Working")}</p>}
      {error && <p role="alert">{error}</p>}
      {mode === 3 && follow && (
        <FollowUps
          list={follow}
          result={screening}
          openResult={(source) => {
            setScreening(undefined);
            if (source)
              void run(false, async (c) => {
                const q = screeningQuery(patientId, source);
                const row = await c.follow.readScreeningResult(q, c.options);
                c.options.signal.throwIfAborted();
                setScreening(validateScreening(row, q));
              });
          }}
          writable={writable}
          save={(cmd, done) =>
            void run(true, async (c) => {
              const row = await c.follow.changeFollowUp(cmd, c.options);
              setFollow(applyChange(follow, cmd, row));
              done();
            })
          }
        />
      )}
      {mode === 1 && (
        <>
          {stalePage && (
            <Button variant="outline" onClick={() => load(1)}>
              {t("저장 후 페이지 새로고침", "Refresh pages after saving")}
            </Button>
          )}
          <ChartPager
            links={links}
            disabled={!!panel || blocked.includes(mode)}
            go={(target) => load(1, target)}
          />
          <BodyTrends panels={panels} />
          <h3>{t("측정 이력", "Measurement history")}</h3>
          {!panels.length && (
            <p>{t("등록된 검사가 없습니다", "No measurements")}</p>
          )}
          {panels.slice(0, visible).map((p) => (
            <div key={p.panelId} className="grid gap-1">
              <strong>
                {p.input?.measuredAt} · {p.input?.deviceId} · {p.panelId} v
                {p.version}{" "}
                {p.input?.testId &&
                  [p.input.source, p.input.testId].join(" · ")}
              </strong>
              <Button variant="outline" onClick={() => loadRevisions(p)}>
                {t("정정 이력", "Revision history")} · {p.panelId}
              </Button>
              {revisions?.current === p && (
                <BodyRevisions
                  key={revisions.links?.number}
                  page={revisions}
                  go={(target) => loadRevisions(p, target)}
                  close={() => setRevisions(undefined)}
                />
              )}
              {p.voided ? (
                t("무효", "Voided")
              ) : (
                <>
                  <p>
                    {p.input?.values
                      .map((v) =>
                        [
                          regionName(v.region),
                          metricName(v.metric),
                          v.decimalValue,
                          v.unit,
                        ].join(" "),
                      )
                      .join(" · ")}
                  </p>
                  <Button
                    variant="outline"
                    disabled={!writable}
                    onClick={() => edit(p)}
                  >
                    {t("정정 선택", "Select to correct")}
                  </Button>
                </>
              )}
            </div>
          ))}
          {panels.length > visible && (
            <Button variant="outline" onClick={() => setVisible((v) => v + 30)}>
              {t("이력 더 보기", "More history")}
            </Button>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <label>
              {t("측정 시각", "Measured at")}
              <Input
                type={panel ? "text" : "datetime-local"}
                disabled={!!panel}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
              {!panel && (
                <small>
                  {measuredAt ||
                    t("측정 시각을 확인하세요", "Check the local time")}
                </small>
              )}
            </label>
            <label>
              {t("기기 ID", "Device ID")}
              <Input
                disabled={!!panel}
                value={device}
                onChange={(e) => {
                  setMatch(undefined);
                  setDevice(e.target.value);
                }}
              />
            </label>
            <label>
              {t("측정 원천", "Measurement source")}
              <Input
                disabled={!!panel}
                value={source}
                onChange={(e) => {
                  setMatch(undefined);
                  setSource(e.target.value);
                }}
              />
            </label>
            <label>
              {t("외부 검사 번호", "External test ID")}
              <Input
                disabled={!!panel}
                value={testId}
                onChange={(e) => {
                  setMatch(undefined);
                  setTestId(e.target.value);
                }}
              />
            </label>
            {invalidKey && (
              <p>
                {t(
                  "원천, 기기 ID와 외부 검사 번호를 함께 입력하세요.",
                  "Enter source, device ID and external test ID together.",
                )}
              </p>
            )}
            {metrics
              .slice(1)
              .flatMap((_, i) =>
                [4, 5].includes(i + 1)
                  ? [0, 1, 2, 3, 4, 5].map((r) => [i + 1, r])
                  : [[i + 1, 0]],
              )
              .map(([m, r]) => {
                const key = m + "-" + r;
                return (
                  <label key={key}>
                    {regionName(r)} {metricName(m)} ({units[m]})
                    <Input
                      inputMode="decimal"
                      value={values[key] ?? ""}
                      onChange={(e) =>
                        setValues({ ...values, [key]: e.target.value })
                      }
                    />
                  </label>
                );
              })}
          </div>
          <details>
            <summary>{t("목표 (kg)", "Targets (kg)")}</summary>
            {targetKeys.map((k, i) => (
              <label key={k}>
                {targetLabels[i]}
                <Input
                  value={targets[i]}
                  inputMode="decimal"
                  aria-invalid={!validTarget(i, targets[i])}
                  onChange={(e) =>
                    setTargets(
                      targets.map((v, n) => (i === n ? e.target.value : v)),
                    )
                  }
                />
              </label>
            ))}
          </details>
          {match && !panel && (
            <section
              className="grid gap-2"
              aria-label={t("기존 검사", "Existing measurement")}
            >
              <strong>
                {t(
                  "이미 등록된 검사입니다. 새로 저장하지 않았습니다.",
                  "Already recorded. No new measurement saved.",
                )}
              </strong>
              <p>
                {match.panelId} v{match.version} · {match.input!.measuredAt} ·{" "}
                {match.input!.source} · {match.input!.deviceId} ·{" "}
                {match.input!.testId}
              </p>
              {match.input!.values.map((v) => (
                <p key={v.metric + "-" + v.region}>
                  {regionName(v.region)} {metricName(v.metric)} ·{" "}
                  {v.decimalValue} {v.unit}
                </p>
              ))}
              {targetKeys.map(
                (k, i) =>
                  match.input![k] !== undefined && (
                    <p key={k}>
                      {targetLabels[i]} · {match.input![k]} kg
                    </p>
                  ),
              )}
              {match.voided ? (
                <p>{t("무효", "Voided")}</p>
              ) : (
                <Button
                  variant="outline"
                  disabled={!writable}
                  onClick={() => {
                    if (
                      confirm(
                        t(
                          "입력값을 기존 저장값으로 바꾸고 정정할까요?",
                          "Replace your entries with the saved values for correction?",
                        ),
                      )
                    )
                      edit(match, true);
                  }}
                >
                  {t("기존 검사 정정 선택", "Open saved values for correction")}
                </Button>
              )}
              <Button variant="outline" onClick={() => setMatch(undefined)}>
                {t("비교 닫기", "Close comparison")}
              </Button>
            </section>
          )}
          {obsoletePanel && (
            <p role="alert">
              {t(
                "측정값이 변경됐습니다. 최신 항목을 다시 선택하세요.",
                "Measurement changed. Reselect the latest panel.",
              )}
            </p>
          )}
          {panel && (
            <>
              <Input
                placeholder={t("정정 또는 무효 사유", "Reason")}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button variant="outline" onClick={() => edit()}>
                {t("신규 입력", "New entry")}
              </Button>
              <Button
                variant="destructive"
                disabled={!writable || obsoletePanel || !reason.trim()}
                onClick={() => {
                  if (
                    confirm(t("측정을 무효 처리합니까?", "Void measurement?"))
                  )
                    saveBody(true);
                }}
              >
                {t("무효 처리", "Void")}
              </Button>
            </>
          )}
          <Button
            disabled={
              !writable ||
              obsoletePanel ||
              invalidKey ||
              (!!match && !panel) ||
              !validValues(fields) ||
              !targets.every((v, i) => validTarget(i, v)) ||
              !measuredAt ||
              (!!panel && !reason.trim())
            }
            onClick={() => saveBody()}
          >
            {panel
              ? t("측정 정정", "Correct")
              : t("측정 등록", "Record measurements")}
          </Button>
        </>
      )}
      {mode === 2 && (
        <>
          <ChartPager
            links={studyLinks}
            listLabel={t("검사 페이지", "Study pages")}
            go={(target) => load(2, target)}
          />
          {!studies.length && (
            <p>{t("영상 검사가 없습니다", "No imaging studies")}</p>
          )}
          {studies.map((s) => (
            <Button
              key={s.studyUid}
              variant="outline"
              onClick={() =>
                void run(false, async (c) => {
                  if (!discardEdits(true)) return;
                  const { detail: d, worklist } = await readImaging(
                    c,
                    patientId,
                    s.studyUid,
                  );
                  c.options.signal.throwIfAborted();
                  replaceWorklist(worklist);
                  setDetail(d);
                  setLabel("");
                  selectReport();
                })
              }
            >
              {s.modality} · {s.performedAt} · {s.description} ·{" "}
              {s.accession || s.studyUid}
            </Button>
          ))}
          {uid && detail && (
            <>
              <strong>
                {t("선택한 검사", "Selected study")} · {detail.study?.accession}{" "}
                · {uid}
              </strong>
              {viewer}
              {detail.annotations.map((a) => (
                <p key={a.annotationId}>
                  {a.input?.label} · {a.input?.frame?.sopUid} #
                  {a.input?.frame?.frameNumber}
                  {a.roiReview === Review.COMPLETE &&
                    t(
                      " · ROI 검토 완료 (주석에만 적용)",
                      " · ROI reviewed (annotation only)",
                    )}
                  {a.roiReview === Review.NEEDS_REVIEW &&
                    t(" · ROI 검토 필요", " · ROI needs review")}
                  {a.roiReview === Review.FOLLOWING &&
                    t(" · ROI 추적 중", " · ROI follow-up")}
                </p>
              ))}
              {!!detail.keyImages.length && (
                <Input
                  value={label}
                  placeholder={t("키 이미지 주석", "Key image note")}
                  onChange={(e) => setLabel(e.target.value)}
                />
              )}
              {detail.keyImages.map((f) => (
                <Button
                  key={f.sopUid + ":" + f.frameNumber}
                  disabled={!writable || !label.trim() || !f.frameNumber}
                  variant="outline"
                  onClick={() =>
                    void run(true, async (c) => {
                      const a = await c.imaging.saveAnnotationRevision(
                        {
                          revision: revision(),
                          input: { studyUid: uid, frame: f, label },
                        },
                        c.options,
                      );
                      check(
                        a.patientId === patientId &&
                          a.annotationId &&
                          a.version &&
                          a.input?.studyUid === uid &&
                          a.input.frame?.sopUid === f.sopUid &&
                          a.input.frame.frameNumber === f.frameNumber &&
                          a.input.frame.seriesUid === f.seriesUid,
                      );
                      setDetail({
                        ...detail,
                        annotations: [...detail.annotations, a],
                      });
                      setLabel("");
                    })
                  }
                >
                  {t("주석 추가", "Add note")} · {f.sopUid} #{f.frameNumber}
                </Button>
              ))}
              <Button variant="outline" onClick={() => loadReports()}>
                {t("판독 목록 새로고침", "Refresh reports")}
              </Button>
              <ChartPager
                links={reportLinks}
                listLabel={t("판독 페이지", "Report pages")}
                go={loadReports}
              />
              <Button
                variant="outline"
                onClick={() => {
                  if (discardEdits()) selectReport();
                }}
              >
                {t("새 판독", "New report")}
              </Button>
              {reports.map((r) => (
                <Button
                  key={r.reportId}
                  variant="outline"
                  onClick={() => {
                    if (discardEdits()) selectReport(r);
                  }}
                >
                  {statusName(r.status)} v{r.version} · {r.input?.impression}{" "}
                  {currentReceipt(r) && r.acknowledgedAt}
                </Button>
              ))}
              {report && (
                <Button
                  variant="outline"
                  onClick={() =>
                    void run(false, async (c) => {
                      setHistory(undefined);
                      check(
                        uid &&
                          report.patientId === patientId &&
                          report.input?.studyUid === uid,
                      );
                      const h = await c.reports.readHistory(
                        {
                          patientId,
                          reportId: report.reportId,
                          studyUid: uid,
                          expectedVersion: report.version,
                        },
                        c.options,
                      );
                      c.options.signal.throwIfAborted();
                      setHistory(priorReports(h, report));
                    })
                  }
                >
                  {t("판독 이력", "Report history")}
                </Button>
              )}
              {stale && (
                <p role="alert">
                  {t(
                    "최신 판독을 다시 선택하세요.",
                    "Select the current revision before saving.",
                  )}
                </p>
              )}
              {report && (
                <p>
                  {statusName(report.status)} · {report.reportId} · v
                  {report.version} {report.signedBy} {report.signedAt}
                </p>
              )}
              {report &&
                attachments(
                  report,
                  report.status === Status.DRAFT || published,
                )}
              {report?.addenda.map((a) => (
                <p key={a.version}>
                  {t("추기", "Addendum")} v{a.version} · {a.signedBy} ·{" "}
                  {a.signedAt} · {a.text}
                </p>
              ))}
              {report && published && (
                <p>
                  {hasCurrentNotification(report)
                    ? t(
                        "현재 판독 통보 기록 있음",
                        "Current notification recorded",
                      )
                    : t(
                        "현재 판독 통보 기록 없음",
                        "No current notification",
                      )}{" "}
                  ·{" "}
                  {currentReceipt(report)
                    ? t("수신 확인", "Acknowledged")
                    : t("미확인", "Awaiting acknowledgement")}
                </p>
              )}
              {report && contacts(report)}
              {report && history && (
                <ReportHistory
                  rows={history}
                  current={report}
                  close={() => setHistory(undefined)}
                  details={(h) => (
                    <>
                      <p>{statusName(h.status)}</p>
                      {h.addenda.map((a) => (
                        <p key={a.version}>
                          v{a.version} · {a.signedBy} · {a.signedAt} · {a.text}
                        </p>
                      ))}
                      {currentReceipt(h) && (
                        <p>
                          {h.acknowledgedBy} · {h.acknowledgedAt}
                        </p>
                      )}
                      {contacts(h)}
                      {attachments(h)}
                    </>
                  )}
                />
              )}
              {findings.map((finding, i) =>
                finding.frames.map((frame, j) => (
                  <Button
                    key={i + ":" + j}
                    variant="outline"
                    disabled={!allowed("pacs")}
                    onClick={() => {
                      setPreview(undefined);
                      void run(false, async (c) => {
                        check(allowed("pacs"));
                        const q = create(FramePreviewQuerySchema, {
                          patientId,
                          studyUid: uid,
                          frame,
                        });
                        validatePreviewRequest(q);
                        const row = await c.imaging.readFramePreview(
                          q,
                          c.options,
                        );
                        c.options.signal.throwIfAborted();
                        setPreview(validatePreview(q, row));
                      });
                    }}
                  >
                    {t("소견", "Finding")} {i + 1} ·{" "}
                    {t("프레임 미리보기", "Preview frame")} {frame.sopUid} #
                    {frame.frameNumber}
                  </Button>
                )),
              )}
              {preview && (
                <EvidencePreview
                  row={preview}
                  close={() => setPreview(undefined)}
                />
              )}
              <fieldset
                className="grid gap-3"
                disabled={
                  !!report && report.status !== Status.DRAFT && !published
                }
              >
                <ReportFindings
                  items={findings}
                  setItems={(items) => {
                    setPreview(undefined);
                    setFindings(items);
                  }}
                  frames={detail.keyImages}
                />
                <label>
                  {t("권고", "Recommendation")}
                  <Textarea
                    value={recommendation}
                    onChange={(e) => setRecommendation(e.target.value)}
                  />
                </label>
                <label>
                  {t("결론", "Impression")}
                  <Textarea
                    value={impression}
                    onChange={(e) => setImpression(e.target.value)}
                  />
                </label>
              </fieldset>
              {published && (
                <Input
                  placeholder={t("정정 사유", "Reason")}
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                />
              )}
              {(!report || report.status === Status.DRAFT || published) && (
                <label>
                  {t(
                    "저장 시 PDF 전송 (최대 3 MiB)",
                    "Upload PDF on save (up to 3 MiB)",
                  )}
                  <Input
                    type="file"
                    accept="application/pdf,.pdf"
                    disabled={!writable}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      if (!file.size || file.size > 3 * 1024 * 1024) {
                        setError(
                          t("PDF 크기를 확인하세요.", "Check PDF size."),
                        );
                        setPdf(undefined);
                        return;
                      }
                      setPdf(file);
                    }}
                  />
                </label>
              )}
              {pdf && !!report?.input?.attachmentRefs.length && (
                <p>
                  {t(
                    "새 PDF 1건 추가 · 기존 첨부 제외",
                    "Adding one PDF · Previous files removed",
                  )}
                  : {report.input.attachmentRefs.length - retained.length}
                </p>
              )}
              {pdf && (
                <Button variant="outline" onClick={() => setPdf(undefined)}>
                  {pdf.name} · {t("선택 해제", "Remove selected PDF")}
                </Button>
              )}
              {(!report || report.status === Status.DRAFT || published) && (
                <Button
                  disabled={
                    !writable ||
                    stale ||
                    !validFindings(findings) ||
                    !impression.trim() ||
                    (published &&
                      (!reportReason.trim() ||
                        !!addendum ||
                        !!recipient ||
                        !!channel))
                  }
                  onClick={() => update(published ? "amend" : "saveDraft")}
                >
                  {published
                    ? t("판독 정정", "Amend")
                    : t("초안 저장", "Save draft")}
                </Button>
              )}
              {report?.status === Status.DRAFT && (
                <Button
                  variant="outline"
                  disabled={
                    !writable ||
                    !canPublish("publishPreliminary", report, reports, dirty)
                  }
                  onClick={() => {
                    if (
                      confirm(
                        t(
                          "저장된 초안을 예비 판독으로 발행할까요?",
                          "Publish saved draft as preliminary?",
                        ),
                      )
                    )
                      update("publishPreliminary");
                  }}
                >
                  {t("예비 판독 발행", "Publish preliminary")}
                </Button>
              )}
              {(report?.status === Status.DRAFT ||
                report?.status === Status.PRELIMINARY) && (
                <Button
                  disabled={
                    !writable || !canPublish("issue", report, reports, dirty)
                  }
                  onClick={() => {
                    if (
                      confirm(
                        t("저장된 판독을 확정합니까?", "Issue saved report?"),
                      )
                    )
                      update("issue");
                  }}
                >
                  {t("판독 확정", "Issue report")}
                </Button>
              )}
              {published && (
                <>
                  {(canAppend || !!addendum) && (
                    <>
                      <Textarea
                        aria-label={t("추기 내용", "Addendum text")}
                        value={addendum}
                        onChange={(e) => setAddendum(e.target.value)}
                      />
                      <Button
                        disabled={!appendReady}
                        onClick={() => {
                          if (
                            window.confirm(
                              t(
                                "저장된 판독에 추기를 발행할까요?",
                                "Append to the saved report?",
                              ),
                            )
                          )
                            update("appendAddendum");
                        }}
                      >
                        {t("추기 발행", "Append addendum")}
                      </Button>
                    </>
                  )}
                  <Button
                    disabled={
                      !writable ||
                      stale ||
                      dirty ||
                      !!addendum ||
                      !!reportReason ||
                      !!recipient ||
                      !!channel ||
                      (!!report && currentReceipt(report))
                    }
                    onClick={() => update("acknowledge")}
                  >
                    {t("수신 확인", "Acknowledge")}
                  </Button>
                  <p>
                    {t(
                      "이미 진행한 통보를 기록합니다. 메시지는 발송되지 않습니다.",
                      "Log an existing contact. No message will be sent.",
                    )}
                  </p>
                  <Input
                    placeholder={t("통보 대상", "Recipient")}
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                  />
                  <Input
                    placeholder={t("통보 수단", "Channel")}
                    value={channel}
                    onChange={(e) => setChannel(e.target.value)}
                  />
                  <Button
                    disabled={
                      !writable ||
                      stale ||
                      dirty ||
                      !!addendum ||
                      !!reportReason ||
                      !report?.contentVersion ||
                      report.contentVersion > report.version ||
                      !recipient.trim() ||
                      !channel.trim()
                    }
                    onClick={() => update("recordNotification")}
                  >
                    {t("통보 이력 기록", "Record notification")}
                  </Button>
                </>
              )}
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
