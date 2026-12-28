import { tr } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { Account } from "@/auth/Access";
import {
  Check,
  ChevronDown,
  CircleHelp,
  Database,
  ScanLine,
  Server,
} from "lucide-react";
import type { Source } from "../types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
const sources = { sample: "샘플 데이터", api: "FHIR API" };
export function PatientHeader({
  source,
  change,
}: {
  source: Source;
  change: (value: Source) => void;
}) {
  return (
    <header className="mast">
      <div className="wrap">
        <div className="brand">
          <svg viewBox="0 0 38 38" aria-hidden="true">
            <rect width="38" height="38" rx="12" fill="currentColor" />
            <path
              d="M8 19h6l3-9 5 18 3-9h5"
              stroke="white"
              strokeWidth="3.2"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          OpenHealth
        </div>
        <div className="flex items-center gap-3">
          <Link to="/emr" className="font-semibold text-foreground text-sm">
            EMR
          </Link>
          <Link
            to="/imaging"
            aria-label={tr("의료 영상")}
            title={tr("의료 영상")}
            className="flex items-center gap-2 text-sm font-semibold text-foreground p-2"
          >
            <ScanLine size={18} />
            <span className="hidden sm:inline">{tr("의료 영상")}</span>
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="mode">
                {source === "sample" ? <Database /> : <Server />}
                {tr(sources[source])}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {(
                (import.meta.env.VITE_PUBLIC_DEMO === "true"
                  ? ["sample"]
                  : ["api", "sample"]) as Source[]
              ).map((s) => (
                <DropdownMenuItem key={s} onSelect={() => change(s)}>
                  {s === "api" ? <Server /> : <Database />}
                  {tr(sources[s])}
                  {source === s && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Account />
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={tr("도움말")}>
                <CircleHelp className="size-5" />
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{tr("환자 조회 안내")}</DialogTitle>
                <DialogDescription>OpenHealth · FHIR R4</DialogDescription>
              </DialogHeader>
              <p>
                {tr(
                  "샘플 데이터는 가상 환자입니다. 실제 서버를 조회하려면 상단에서 FHIR API를 선택하세요. 전환하면 이전 검색과 환자 정보가 지워집니다.",
                )}
              </p>
              <p>
                {tr(
                  "이름 또는 식별자로 검색하거나 FHIR ID로 한 명을 조회하세요. 식별자는 값 또는 system|value 형식으로 입력합니다. 검색어 없이 검색하면 전체 목록을 요청합니다.",
                )}
              </p>
              <p>
                {tr(
                  "목록에서 환자를 선택하면 최신 상세 정보를 요청합니다. JSON 탭에서 응답 내용을 확인할 수 있습니다. 복사한 정보는 기기 클립보드에 남을 수 있습니다.",
                )}
              </p>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </header>
  );
}
