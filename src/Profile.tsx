import { JsonView } from "@/components/JsonView";
import { tr, locale } from "@/i18n";
import { useState } from "react";
import {
  BadgeCheck,
  CalendarDays,
  Check,
  Clock3,
  CodeXml,
  Copy,
  FileText,
  Fingerprint,
  MapPin,
  Phone,
  UserRound,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Detail, Summary } from "./types";

export function gender(code: string) {
  return (
    (
      {
        male: tr("남성"),
        female: tr("여성"),
        other: tr("기타"),
        unknown: tr("미상"),
      } as Record<string, string>
    )[code] ?? "—"
  );
}

const birthDate = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const timestampOptions: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
};
const timestamp = {
  en: new Intl.DateTimeFormat("en", timestampOptions),
  ko: new Intl.DateTimeFormat("ko", timestampOptions),
};

function date(value: string) {
  if (!value) return "—";
  const time = Date.parse(value);
  if (Number.isNaN(time)) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value))
    return locale() === "ko"
      ? value.replaceAll("-", ". ")
      : birthDate.format(time);
  return value.includes("T") ? timestamp[locale()].format(time) : value;
}

export function Avatar({ row }: { row: Summary }) {
  const tone = Array.from(row.id).reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
  return (
    <span className={"avatar tone" + tone} aria-hidden>
      {Array.from(row.name)[0] || <UserRound />}
    </span>
  );
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [state, set] = useState("idle");
  return (
    <Button
      aria-label={label + tr(" 복사")}
      title={label + tr(" 복사")}
      variant="ghost"
      size="icon"
      className="copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("done");
        } catch {
          set("error");
        }
        setTimeout(() => set("idle"), 1800);
      }}
    >
      {state === "done" ? <Check /> : <Copy />}
      {state !== "idle" && (
        <span role="status">
          {state === "done" ? tr("복사 완료") : tr("복사 실패")}
        </span>
      )}
    </Button>
  );
}

function Wave() {
  return (
    <svg
      className="wave"
      viewBox="0 0 410 146"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="pulse">
          <stop stopColor="#0eaa9d" stopOpacity="0" />
          <stop offset=".57" stopColor="#13ae9c" stopOpacity=".78" />
          <stop offset="1" stopColor="#10aa99" stopOpacity=".16" />
        </linearGradient>
        <pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="1.15" fill="#008f85" opacity=".14" />
        </pattern>
      </defs>
      <rect x="112" width="310" height="146" fill="url(#dots)" />
      {Array.from({ length: 19 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${94 + i * 3} C130 ${164 - i * 6} 160 ${4 + i * 7} 290 ${76 + i * 3} S390 ${54 + i * 4} 440 ${24 + i * 4}`}
          stroke="url(#pulse)"
          opacity=".24"
          fill="none"
        />
      ))}
      <path
        d="M18 79h121l14-13 15 13h34l17-48 23 82 16-50 12 16h124"
        fill="none"
        stroke="url(#pulse)"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <circle cx="270" cy="79" r="10" fill="#0fa899" opacity=".14" />
      <circle
        cx="270"
        cy="79"
        r="4.5"
        fill="#12a799"
        stroke="white"
        strokeWidth="2"
      />
    </svg>
  );
}

export function Profile({ detail }: { detail: Detail }) {
  const { row, identifiers } = detail;
  const attributes = [
    [CalendarDays, tr("생년월일"), date(row.birth)],
    [UserRound, tr("성별"), gender(row.gender)],
    [Phone, tr("연락처"), detail.phone || "—"],
    [MapPin, tr("주소"), detail.address || "—"],
  ] as const;
  return (
    <>
      <div className="hero">
        <Wave />
        <Avatar row={row} />
        <div className="identity">
          <div>
            <h2>{row.name || tr("이름 미등록")}</h2>
            {row.active !== null && (
              <Badge className={row.active ? "active" : "inactive"}>
                <i />
                {row.active ? tr("활성") : tr("비활성")}
              </Badge>
            )}
          </div>
          <div className="resource-id">
            Patient/{row.id}
            <CopyButton label="FHIR ID" value={row.id} />
          </div>
        </div>
      </div>
      <Tabs defaultValue="summary" className="profile-tabs">
        <TabsList variant="line" aria-label={tr("조회 형식")}>
          <TabsTrigger value="summary">
            <FileText />
            {tr("기본 정보")}
          </TabsTrigger>
          <TabsTrigger value="json">
            <CodeXml />
            FHIR JSON
          </TabsTrigger>
        </TabsList>
        <TabsContent value="summary" className="summary">
          <h3>{tr("인적 사항")}</h3>
          <dl className="attributes">
            {attributes.map(([Icon, label, value]) => (
              <div key={label}>
                <dt>
                  <Icon />
                  {label}
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <h3>
            {tr("식별자")} <span>{identifiers.length}</span>
          </h3>
          {identifiers.length ? (
            <div className="identifiers">
              {identifiers.map(({ value, system }, i) => (
                <div key={i}>
                  <Fingerprint />
                  <div>
                    <strong>{value || "—"}</strong>
                    <small>{system || tr("시스템 미등록")}</small>
                  </div>
                  {value && (
                    <CopyButton label={tr("식별자 ") + (i + 1)} value={value} />
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">{tr("등록된 식별자가 없습니다.")}</p>
          )}
        </TabsContent>
        <TabsContent value="json" className="json">
          <div>
            <span>application/fhir+json</span>
            <CopyButton value={detail.json} label="JSON" />
          </div>
          <JsonView text={detail.json} />
        </TabsContent>
      </Tabs>
      <div className="detail-footer">
        <span>
          <Clock3 />
          {tr("최종 수정")}&ensp;{date(detail.updated)}
        </span>
        <span>
          <BadgeCheck />
          FHIR R4
        </span>
      </div>
    </>
  );
}
