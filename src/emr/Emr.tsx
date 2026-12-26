import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  ClipboardList,
  ChevronRight,
  ChartNoAxesCombined,
  FileText,
  FlaskConical,
  HeartPulse,
  LibraryBig,
  LoaderCircle,
  Pill,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Stethoscope,
  UserRound,
  UsersRound,
} from "lucide-react";
import { Account } from "@/auth/Access";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { JsonView } from "@/components/JsonView";
import { useLocale } from "@/i18n";
import { defaults, usePatients } from "@/patients/usePatients";
import { PatientSearch } from "@/patients/PatientSearch";
import { PatientList } from "@/patients/PatientList";
import { Avatar, gender, Profile } from "@/Profile";
import type { Detail, Source } from "@/types";
import { useClinical, type Kind, type ClinicalItem } from "./clinical";
import "./emr.css";

const demo = import.meta.env.VITE_PUBLIC_DEMO === "true";
function useT() {
  const lang = useLocale();
  return (ko: string, en: string) => (lang === "ko" ? ko : en);
}
const icons = {
  Encounter: Stethoscope,
  Observation: HeartPulse,
  Condition: ClipboardList,
  AllergyIntolerance: ShieldAlert,
  MedicationRequest: Pill,
  DiagnosticReport: FlaskConical,
  ImagingStudy: ScanLine,
  ServiceRequest: FileText,
};
const koreanStatus = new Map(
  Object.entries({
    active: "활성",
    inactive: "비활성",
    finished: "종료",
    completed: "완료",
    final: "최종",
    preliminary: "예비",
    amended: "수정",
    corrected: "정정",
    cancelled: "취소",
    refuted: "배제",
    "entered-in-error": "입력 오류",
    revoked: "철회",
    available: "조회 가능",
    draft: "초안",
    confirmed: "확인",
    unconfirmed: "미확인",
    "in-progress": "진행 중",
    planned: "예정",
    stopped: "중단",
    resolved: "해결",
    unknown: "미상",
  }),
);
function useLabels() {
  const t = useT();
  return {
    Encounter: t("진료", "Visits"),
    Observation: t("측정", "Observations"),
    Condition: t("질환", "Conditions"),
    AllergyIntolerance: t("알레르기", "Allergies"),
    MedicationRequest: t("처방", "Medications"),
    DiagnosticReport: t("검사 보고서", "Reports"),
    ImagingStudy: t("의료 영상", "Imaging"),
    ServiceRequest: t("의뢰", "Orders"),
  };
}
export default function Emr() {
  const t = useT();
  const [source, set] = useState<Source>(
    demo ||
      import.meta.env.MODE === "demo" ||
      import.meta.env.VITE_DATA_SOURCE === "sample"
      ? "sample"
      : "api",
  );
  return (
    <div className="emr">
      <header className="emr-bar">
        <span className="emr-brand">
          <Activity aria-hidden />
          OpenHealth <strong>EMR</strong>
        </span>
        <nav>
          <Link to="/">
            <UsersRound />
            {t("환자 검색", "Patients")}
          </Link>
          <Link to="/imaging">
            <ScanLine />
            {t("영상 뷰어", "Imaging")}
          </Link>
        </nav>
        <div className="emr-source">
          {demo ? (
            <span>{t("합성 데이터 전용", "Synthetic data only")}</span>
          ) : (
            <select
              aria-label={t("데이터 출처", "Data source")}
              value={source}
              onChange={(e) => set(e.target.value as Source)}
            >
              <option value="api">FHIR API</option>
              <option value="sample">{t("샘플 데이터", "Sample data")}</option>
            </select>
          )}
        </div>
        <Account />
      </header>
      <Directory source={source} key={source} sample={() => set("sample")} />
    </div>
  );
}
function Directory({ source, sample }: { source: Source; sample: () => void }) {
  const t = useT();
  const {
    page,
    detail,
    selected,
    criteria,
    send,
    pending,
    error,
    retry,
    mobileDetail,
    setMobileDetail,
  } = usePatients(source);
  const language = useLocale();
  const failure = (
    <div className="emr-center" role="alert">
      <ShieldAlert />
      <strong>
        {error === "denied"
          ? t("조회 권한이 없습니다", "Access denied")
          : t("환자를 불러올 수 없습니다", "Could not load patients")}
      </strong>
      <Button variant="outline" onClick={retry}>
        {t("다시 시도", "Retry")}
      </Button>
      {source === "api" && (
        <Button onClick={sample}>{t("샘플 열기", "Open sample")}</Button>
      )}
    </div>
  );
  return (
    <main className={"emr-layout" + (mobileDetail ? " has-patient" : "")}>
      <aside>
        <div className="emr-search">
          <PatientSearch
            id="emr-search"
            filtered={!!criteria.query}
            submit={(field, query) =>
              send({ ...defaults, field, query, type: "search" })
            }
          />
        </div>
        {page && page.rows.length ? (
          <PatientList {...{ page, criteria, send, pending, selected }} />
        ) : pending ? (
          <Loading />
        ) : error ? (
          failure
        ) : (
          <div className="emr-center">
            <UserRound />
            {t("검색 결과 없음", "No patients found")}
          </div>
        )}
      </aside>
      <section className="emr-record">
        <Button
          className="emr-back"
          variant="ghost"
          onClick={() => setMobileDetail(false)}
        >
          <ArrowLeft />
          {t("환자 목록", "Patients")}
        </Button>
        {pending ? (
          <Loading />
        ) : error ? (
          failure
        ) : detail ? (
          <Chart
            key={detail.row.id + "-" + language}
            detail={detail}
            source={source}
          />
        ) : (
          <div className="emr-center">
            <LibraryBig />
            {t("환자를 선택하세요", "Select a patient")}
          </div>
        )}
      </section>
    </main>
  );
}
function Loading() {
  const t = useT();
  return (
    <div className="emr-center" role="status">
      <LoaderCircle className="animate-spin" />
      {t("불러오는 중", "Loading")}
    </div>
  );
}
function Chart({ detail, source }: { detail: Detail; source: Source }) {
  const t = useT(),
    labels = useLabels();
  const locale = useLocale();
  const statusLabel = (value: string) =>
    locale === "ko"
      ? value
          .split(" · ")
          .map((code) => koreanStatus.get(code) ?? code)
          .join(" · ")
      : value;
  const { row } = detail;
  const data = useClinical(row.id, source);
  const [tab, select] = useState<Kind | "summary" | "timeline" | "profile">(
    "summary",
  );
  const [selection, setSelection] =
    useState<Pick<ClinicalItem, "kind" | "id">>();
  const open = (item?: ClinicalItem) =>
    setSelection(item && { kind: item.kind, id: item.id });
  const [phrase, filter] = useState("");
  const busy = data.some((d) => d.query.isFetching);
  const timestamp = (item: ClinicalItem) => {
    const time = Date.parse(item.date);
    return Number.isFinite(time) ? time : Number.MIN_SAFE_INTEGER;
  };
  const newest = (a: ClinicalItem, b: ClinicalItem) =>
    timestamp(b) - timestamp(a);
  const live = data
    .flatMap((d) => (d.query.isError ? [] : (d.query.data?.items ?? [])))
    .sort(newest);
  const record =
    selection &&
    live.find((r) => r.kind === selection.kind && r.id === selection.id);
  const current = live.filter(
    (r) =>
      !["entered-in-error", "refuted", "cancelled", "revoked"].includes(
        r.status,
      ),
  );
  const results = current.filter(
    (r) =>
      r.kind === "Observation" &&
      r.value &&
      ["final", "amended", "corrected"].includes(r.status),
  );
  const latest = [...new Map(results.map((r) => [r.title, 0])).keys()]
    .slice(0, 3)
    .map((title) => results.find((r) => r.title === title)!);
  const meta = data.find((d) => d.kind === tab)?.query;
  const selected = live.filter(
    (r) =>
      (tab === "timeline" || tab === r.kind) &&
      [
        r.title,
        r.value,
        r.date,
        r.status,
        statusLabel(r.status),
        labels[r.kind],
      ].some((v) => v.toLowerCase().includes(phrase.trim().toLowerCase())),
  );
  const alerts = data.filter((d) => d.query.isError || d.query.data?.partial);
  const choose = (id: typeof tab) => {
    select(id);
    filter("");
    open(undefined);
  };
  const allergies = current.filter((x) => x.kind === "AllergyIntolerance");
  const display = (r: ClinicalItem) => {
    const Icon = icons[r.kind];
    return (
      <button
        className="emr-event"
        key={r.kind + "/" + r.id}
        onClick={() => open(r)}
      >
        <span className={"emr-symbol " + r.kind}>
          <Icon />
        </span>
        <span>
          <b>{r.title}</b>
          <small>
            {labels[r.kind]}
            {r.status ? " · " + statusLabel(r.status) : ""}
          </small>
        </span>
        <span>
          {r.value && <b>{r.value}</b>}
          <small>{r.date.slice(0, 10) || "—"}</small>
        </span>
        <ChevronRight />
      </button>
    );
  };
  const group = (
    kind: Kind,
    title: string,
    list: ClinicalItem[],
    next: typeof tab = kind,
  ) => {
    const state = data.find((d) => d.kind === kind)?.query;
    return (
      <section className="emr-card" key={kind}>
        <h3>
          <button onClick={() => choose(next)}>
            {title}
            <ArrowUpRight />
          </button>
        </h3>
        {list.length ? (
          list.map(display)
        ) : (
          <div className="emr-muted">
            {state?.isPending
              ? t("조회 중", "Loading")
              : state?.isError
                ? t("조회 불가", "Unavailable")
                : t("표시할 기록 없음", "No entries to display")}
          </div>
        )}
      </section>
    );
  };
  const byKind = (kind: Kind) =>
    current.filter((x) => x.kind === kind).slice(0, 3);
  const navigation = (id: typeof tab, label: string, icon?: ReactNode) => (
    <button key={id} aria-pressed={tab === id} onClick={() => choose(id)}>
      {icon}
      {label}
    </button>
  );
  return (
    <>
      <div className="emr-banner">
        <Avatar row={row} />
        <div>
          <h1>{row.name}</h1>
          <p>
            {[row.identifier || row.id, row.birth, gender(row.gender)]
              .filter(Boolean)
              .join("   ·   ")}
          </p>
        </div>
        <div className="emr-right">
          <span>
            {source === "sample"
              ? t("샘플 차트", "Sample chart")
              : t("FHIR · 읽기 전용", "FHIR · Read only")}
          </span>
          <Button
            variant="outline"
            size="icon"
            disabled={busy}
            aria-label={t("차트 새로고침", "Refresh chart")}
            onClick={() => {
              open(undefined);
              data.forEach((d) => void d.query.refetch());
            }}
          >
            <RefreshCw className={busy ? "animate-spin" : ""} />
          </Button>
        </div>
      </div>
      <div className="emr-nav">
        {navigation("summary", t("요약", "Overview"), <ChartNoAxesCombined />)}
        {navigation("timeline", t("진료 이력", "Timeline"), <CalendarDays />)}
        {data.map((d) => navigation(d.kind, labels[d.kind]))}
        {navigation("profile", t("환자 정보", "Profile"))}
        <select
          className="emr-sections"
          aria-label={t("차트 항목", "Chart section")}
          value={tab === "summary" || tab === "timeline" ? "" : tab}
          onChange={(e) => choose(e.target.value as typeof tab)}
        >
          <option value="" disabled>
            {t("차트 항목", "Sections")}
          </option>
          {data.map(({ kind }) => (
            <option value={kind} key={kind}>
              {labels[kind]}
            </option>
          ))}
          <option value="profile">{t("환자 정보", "Profile")}</option>
        </select>
      </div>
      <div className="emr-body" key={tab}>
        {alerts.length > 0 && (
          <div className="emr-alert" role="status">
            {alerts.map((d) => (
              <button key={d.kind} onClick={() => choose(d.kind)}>
                {labels[d.kind]} ·{" "}
                {d.query.isError
                  ? t("조회 실패", "Unavailable")
                  : t("일부 결과", "Partial results")}
              </button>
            ))}
          </div>
        )}
        {tab === "summary" ? (
          <>
            <button
              className={"emr-allergy" + (allergies.length ? " listed" : "")}
              onClick={() => choose("AllergyIntolerance")}
            >
              <ShieldAlert />
              <b>{labels.AllergyIntolerance}</b>
              <span>
                {allergies
                  .map(
                    (r) =>
                      r.title +
                      (r.status ? " (" + statusLabel(r.status) + ")" : ""),
                  )
                  .join(", ") || t("기록 미확인", "No confirmed record")}
              </span>
              <ChevronRight />
            </button>
            {latest.length > 0 && (
              <div className="emr-metrics">
                {latest.map((item) => (
                  <button key={item.id} onClick={() => open(item)}>
                    <span>
                      <HeartPulse />
                      {item.title}
                    </span>
                    <strong>{item.value}</strong>
                    <small>{item.date.slice(0, 10)}</small>
                  </button>
                ))}
              </div>
            )}
            <div className="emr-grid">
              <div>
                {group(
                  "Encounter",
                  t("최근 기록", "Recent activity"),
                  current.filter((r) => r.kind !== "Observation").slice(0, 5),
                  "timeline",
                )}
                {group(
                  "DiagnosticReport",
                  labels.DiagnosticReport,
                  byKind("DiagnosticReport"),
                )}
              </div>
              <div>
                {group("Condition", labels.Condition, byKind("Condition"))}
                {group(
                  "MedicationRequest",
                  labels.MedicationRequest,
                  byKind("MedicationRequest"),
                )}
                {group(
                  "ServiceRequest",
                  labels.ServiceRequest,
                  byKind("ServiceRequest"),
                )}
              </div>
            </div>
          </>
        ) : tab === "profile" ? (
          <div className="emr-profile">
            <Profile detail={detail} />
          </div>
        ) : (
          <>
            <div className="emr-filter">
              <h2>
                {tab === "timeline" ? t("진료 이력", "Timeline") : labels[tab]}
              </h2>
              <input
                type="search"
                value={phrase}
                onChange={(e) => filter(e.target.value)}
                placeholder={t("기록 검색", "Search records")}
                aria-label={t("기록 검색", "Search records")}
              />
              {tab === "ImagingStudy" && (
                <Link to="/imaging">{t("뷰어 열기", "Open viewer")} ↗</Link>
              )}
            </div>
            {meta?.isError ? (
              <div className="emr-center" role="alert">
                {t(
                  "요청한 기록을 확인할 수 없습니다.",
                  "This resource could not be verified.",
                )}
                <Button onClick={() => void meta.refetch()}>
                  {t("다시 시도", "Retry")}
                </Button>
              </div>
            ) : meta?.isPending ? (
              <Loading />
            ) : (
              <section className="emr-card">
                {selected.length ? (
                  selected.map(display)
                ) : (
                  <div className="emr-muted">
                    {t("표시할 기록 없음", "No entries to display")}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
      <Dialog
        open={!!record}
        onOpenChange={(visible) => {
          if (!visible) open(undefined);
        }}
      >
        <DialogContent className="max-h-[86dvh] overflow-auto">
          {record && (
            <>
              <DialogTitle>{record.title}</DialogTitle>
              <DialogDescription>
                {row.name} · {row.id} · {record.kind}
              </DialogDescription>
              <div className="emr-json">
                <JsonView text={JSON.stringify(record.raw, null, 2)} />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
