import { Link } from "@tanstack/react-router";
import { Account } from "@/auth/Access";
import { tr } from "@/i18n";
import { useRef, type ChangeEvent } from "react";
import {
  ArrowLeft,
  Activity,
  ScanLine,
  FolderOpen,
  Files,
  Maximize,
  LoaderCircle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import Archive from "./Archive";
import Workbench from "./workstation/Workbench";
import { VideoStudy } from "./workstation/VideoStudy";
import { useStudy, type RemoteSeries } from "./workstation/useStudy";
import "./viewer.css";
import "./workstation/workstation.css";

export default function Viewer({
  source,
  close,
}: { source?: RemoteSeries; close?: () => void } = {}) {
  const {
    ledger,
    originals,
    annotations,
    setAnnotations,
    study,
    setStudy,
    series,
    select,
    progress,
    error,
    setError,
    fail,
    load,
  } = useStudy(source);
  const file = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null);
  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    void load(Array.from(e.target.files || []));
    e.target.value = "";
  };
  return (
    <main
      className="iv"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (!source) void load(Array.from(e.dataTransfer.files));
      }}
    >
      <header>
        {source ? (
          <>
            <Button variant="outline" onClick={close}>
              <ArrowLeft />
              {tr("닫기")}
            </Button>
            <span>
              {source.ids[0]?.[0]} · {source.ids[0]?.[1]}
            </span>
          </>
        ) : (
          <>
            <Link
              to="/"
              title={tr("환자 목록")}
              aria-label={"OpenHealth · " + tr("환자 목록")}
            >
              <ArrowLeft />
              <Activity />
              OpenHealth
            </Link>
            <span data-review={tr("병변 검토")}>{tr("의료 영상")}</span>
            <Account />
            <div className="iv-header-actions">
              <Archive open={load} files={originals} />
              <Link to="/anatomy" className="text-foreground p-1">
                {tr("3D 해부학")}
              </Link>
              <Button
                variant="ghost"
                data-native-control
                onClick={() => load()}
              >
                <ScanLine />
                {tr("합성 CT")}
              </Button>
              <Button
                variant="ghost"
                data-native-control
                title={tr("합성 X-ray, PET/CT, MRA 열기")}
                onClick={() => load(undefined, undefined, "modalities")}
              >
                {tr("다중 검사 예제")}
              </Button>
              <Button
                variant="ghost"
                data-native-control
                className="ws-folder"
                onClick={() => folder.current?.click()}
                title={tr("폴더 열기")}
              >
                <FolderOpen />
                <span>{tr("폴더")}</span>
              </Button>
              <Button onClick={() => file.current?.click()}>
                <Files />
                {tr("DICOM · ZIP 열기")}
              </Button>
              <Button
                variant="ghost"
                data-native-control
                title={tr("전체 화면")}
                onClick={() =>
                  document.fullscreenElement
                    ? document.exitFullscreen()
                    : document.documentElement.requestFullscreen?.()
                }
              >
                <Maximize />
              </Button>
            </div>
            <input
              hidden
              ref={file}
              aria-label={tr("DICOM 파일")}
              type="file"
              multiple
              onChange={choose}
            />
            <input
              hidden
              ref={(el) => {
                folder.current = el;
                el?.setAttribute("webkitdirectory", "");
              }}
              aria-label={tr("DICOM 폴더")}
              type="file"
              multiple
              onChange={choose}
            />
          </>
        )}
      </header>
      {error && (
        <div className="iv-error" role="alert">
          {tr(error)}
          <Button
            variant="ghost"
            data-native-control
            title={tr("닫기")}
            onClick={() => setError("")}
          >
            <X />
          </Button>
        </div>
      )}
      {study && progress && (
        <div role="status" className="ws-progress">
          <LoaderCircle className="animate-spin" />
          {progress}
        </div>
      )}
      {study?.catalog.series[series].video ? (
        <VideoStudy
          key={study.revision + "-" + series}
          {...study}
          series={series}
          select={select}
        />
      ) : study ? (
        <Workbench
          ledger={ledger}
          append={(catalog) =>
            setStudy((old) =>
              old && old.engine === study.engine ? { ...old, catalog } : old,
            )
          }
          key={study.revision + "-" + series}
          marks={annotations[series] ?? []}
          setMarks={(update) =>
            setAnnotations((prev) => ({
              ...prev,
              [series]:
                typeof update === "function"
                  ? update(prev[series] ?? [])
                  : update,
            }))
          }
          {...{ ...study, series, select, fail }}
        />
      ) : (
        <div className="iv-loading">
          {progress ? (
            <>
              <LoaderCircle className="animate-spin" />
              {progress}
            </>
          ) : (
            tr("DICOM 또는 ZIP 파일을 여기에 놓으세요.")
          )}
        </div>
      )}
      <footer>
        <span>
          <i />
          {tr("로컬 처리 · WebAssembly")}
        </span>
        <span>{tr("연구용 뷰어 · 진단용 사용 금지")}</span>
      </footer>
    </main>
  );
}
