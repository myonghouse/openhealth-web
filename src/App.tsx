import { useId, useState } from "react";
import {
  ChevronLeft,
  FolderSearch,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { tr } from "@/i18n";
import { Profile } from "./Profile";
import { PatientHeader } from "./patients/PatientHeader";
import { PatientSearch } from "./patients/PatientSearch";
import { PatientList } from "./patients/PatientList";
import { defaults, usePatients } from "./patients/usePatients";
import type { Source } from "./types";

const errorLabels: Record<string, string> = {
  connection: "서버에 연결할 수 없습니다. API 연결을 확인하세요.",
  timeout: "응답 시간이 초과되었습니다.",
  denied: "환자를 조회할 권한이 없습니다.",
  not_found: "해당 FHIR ID의 환자를 찾을 수 없습니다.",
  invalid_id: "FHIR ID는 영문, 숫자, 마침표, 하이픈으로 구성된 1~64자입니다.",
  too_large: "결과가 너무 많습니다. 검색 조건을 좁혀 주세요.",
  id_mismatch: "응답의 환자 ID가 요청과 다릅니다.",
  duplicate_id: "중복된 환자 ID가 있어 표시할 수 없습니다.",
  engine: "조회 엔진을 시작할 수 없습니다. 페이지를 다시 열어 주세요.",
};

export default function App() {
  const [source, setSource] = useState<Source>(
    import.meta.env.VITE_PUBLIC_DEMO === "true" ||
      import.meta.env.MODE === "demo" ||
      import.meta.env.VITE_DATA_SOURCE === "sample"
      ? "sample"
      : "api",
  );
  return <PatientDirectory key={source} source={source} change={setSource} />;
}

function PatientDirectory({
  source,
  change,
}: {
  source: Source;
  change: (source: Source) => void;
}) {
  const searchId = useId();
  const {
    page,
    detail,
    error,
    pending,
    selected,
    criteria,
    send,
    retry,
    mobileDetail,
    setMobileDetail,
  } = usePatients(source);
  const failure = error && (
    <div className="empty" role="alert">
      <TriangleAlert />
      <h3>
        {errorLabels[error]
          ? tr(errorLabels[error])
          : error.startsWith("http_")
            ? tr("서버 오류 (") + error.slice(5) + ")"
            : tr("FHIR 응답을 확인할 수 없습니다.")}
      </h3>
      <Button variant="outline" onClick={retry}>
        {tr("다시 시도")}
      </Button>
      {source === "api" && (
        <Button variant="ghost" onClick={() => change("sample")}>
          {tr("샘플 데이터 보기")}
        </Button>
      )}
    </div>
  );
  const spinner = (
    <div className="empty" role="status">
      <LoaderCircle className="animate-spin" />
      {tr("환자를 조회하고 있습니다")}
    </div>
  );
  return (
    <>
      <PatientHeader source={source} change={change} />
      <main className="wrap">
        <div className="heading">
          <h1>{tr("환자 조회")}</h1>
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => send({ ...criteria, offset: 0, type: "search" })}
          >
            <RefreshCw />
            {tr("새로고침")}
          </Button>
        </div>
        <PatientSearch
          id={searchId}
          filtered={!!criteria.query}
          submit={(field, query) =>
            send({ ...defaults, field, query, type: "search" })
          }
        />
        {!page ? (
          pending ? (
            spinner
          ) : (
            failure
          )
        ) : page.count === 0 && !page.hasMore && !page.moreError ? (
          <div className="panel empty wide">
            <FolderSearch />
            <h2>
              {criteria.query
                ? tr("검색 결과가 없습니다")
                : tr("조회된 환자가 없습니다")}
            </h2>
            <p>
              {criteria.query
                ? tr("검색 기준이나 입력한 값을 확인하세요.")
                : tr("현재 선택한 데이터에 환자가 없습니다.")}
            </p>
            {criteria.query ? (
              <Button variant="outline" type="reset" form={searchId}>
                {tr("전체 목록 보기")}
              </Button>
            ) : (
              source === "api" && (
                <Button variant="outline" onClick={() => change("sample")}>
                  {tr("샘플 데이터 보기")}
                </Button>
              )
            )}
          </div>
        ) : (
          <div className={"workspace" + (mobileDetail ? " show-detail" : "")}>
            <PatientList {...{ page, criteria, send, pending, selected }} />
            <section className="panel detail" aria-label={tr("환자 상세")}>
              <Button
                variant="ghost"
                className="back"
                onClick={() => setMobileDetail(false)}
              >
                <ChevronLeft />
                {tr("환자 목록")}
              </Button>
              {pending
                ? spinner
                : failure ||
                  (detail && <Profile key={detail.row.id} detail={detail} />)}
            </section>
          </div>
        )}
      </main>
    </>
  );
}
