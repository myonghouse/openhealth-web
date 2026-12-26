import { tr } from "@/i18n";
import { Button } from "@/components/ui/button";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  ChevronLeft,
  ChevronRight,
  Users,
} from "lucide-react";
import { Avatar, gender } from "../Profile";
import { usePatientTable } from "./usePatientTable";
import type { Action, Page, Search } from "../types";

export function PatientList({
  page,
  criteria,
  send,
  pending,
  selected,
}: {
  page: Page;
  criteria: Search;
  send: (action: Action) => void;
  pending: boolean;
  selected: string;
}) {
  const table = usePatientTable(page, criteria, send);
  const { count } = page;
  const start = criteria.offset;
  return (
    <section className="panel directory" aria-label={tr("환자 목록")}>
      <div className="list-head">
        <h2>
          <Users />
          {tr("환자 목록")} <span>{count.toLocaleString()}</span>
        </h2>
        <Button
          variant="ghost"
          disabled={count < 2}
          onClick={table.getColumn("name")!.getToggleSortingHandler()}
        >
          {criteria.descending ? <ArrowUpAZ /> : <ArrowDownAZ />}
          {criteria.descending ? tr("이름 역순") : tr("이름순")}
        </Button>
      </div>
      {page.total > page.loaded && (
        <p className="partial">
          {tr("서버 결과")} {page.total}
          {tr("명 중")} {page.loaded}
          {tr("명 로드됨")}
        </p>
      )}
      <div className="rows">
        {table.getRowModel().rows.map(({ original: row }) => (
          <button
            type="button"
            key={row.id}
            className="patient"
            aria-pressed={selected === row.id}
            onClick={() => send({ type: "select", id: row.id })}
          >
            <Avatar row={row} />
            <span className="row-label">
              <strong>{row.name || tr("이름 미등록")}</strong>
              <small>{row.id}</small>
            </span>
            <span className="sex">{gender(row.gender)}</span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
      <div className="pagination">
        <span>
          {start + 1}–{start + page.rows.length} / {count}
          {tr("명")}
        </span>
        <div>
          <Button
            variant="outline"
            size="icon"
            aria-label={tr("이전 페이지")}
            disabled={!table.getCanPreviousPage() || pending}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={tr("다음 페이지")}
            disabled={!table.getCanNextPage() || pending}
            onClick={() => table.nextPage()}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </section>
  );
}
