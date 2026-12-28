import { useEffect, useRef, useState } from "react";
import { tr, useLocale } from "@/i18n";
import { Button } from "@/components/ui/button";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Infinity as InfinityIcon,
  Users,
} from "lucide-react";
import { Avatar, gender } from "../Profile";
import { pageSize, type Action, type Page, type Search } from "../types";
import { usePatientTable } from "./usePatientTable";
import "./paging.css";

const modeKey = "openhealth.patients.infinite-scroll";
const rowHeight = 72;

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
  const language = useLocale();
  const t = (ko: string, en: string) => (language === "en" ? en : ko);
  const table = usePatientTable(page, criteria, send);
  const [infinite, setInfinite] = useState(() => {
    try {
      return localStorage.getItem(modeKey) === "on";
    } catch {
      return false;
    }
  });
  const sentinel = useRef<HTMLDivElement>(null);
  const loadedRows = table.getRowModel().rows.map(({ original }) => original);
  const rows = infinite
    ? loadedRows
    : loadedRows.length > pageSize
      ? loadedRows.slice(criteria.offset, criteria.offset + pageSize)
      : loadedRows;
  const start = infinite ? 0 : criteria.offset;
  const scrollRoot = useRef<HTMLDivElement>(null);
  const first = infinite ? (page.windowStart ?? 0) : 0;
  const end = infinite ? (page.windowEnd ?? rows.length) : rows.length;
  const last = first + rows.length;
  const loadingMore = !!page.loadingMore;
  const canScrollLoad =
    infinite &&
    page.hasMore &&
    !loadingMore &&
    !pending &&
    !page.moreError &&
    last >= end;
  useEffect(() => {
    const root = scrollRoot.current;
    if (!infinite || pending || loadingMore || !root) return;
    const move = () => {
      const top = Math.floor(root.scrollTop / rowHeight);
      const bottom = top + Math.ceil(root.clientHeight / rowHeight);
      if (
        (first > 0 && top < first + 10) ||
        (last < end && bottom > last - 10)
      ) {
        send({
          type: "scroll",
          offset: Math.min(end, top + 58) - pageSize,
          visible: end,
        });
      }
    };
    root.addEventListener("scroll", move, { passive: true });
    move();
    return () => root.removeEventListener("scroll", move);
  }, [infinite, first, last, end, pending, loadingMore, send]);
  useEffect(() => {
    if (!canScrollLoad || !sentinel.current || !scrollRoot.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          send({ type: "scroll", offset: end });
        }
      },
      { root: scrollRoot.current, rootMargin: "0px 0px 96px 0px" },
    );
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [canScrollLoad, end, send]);

  function setMode(next: boolean) {
    setInfinite(next);
    try {
      localStorage.setItem(modeKey, next ? "on" : "off");
    } catch {
      // The current view still works if browser storage is unavailable.
    }
    if (scrollRoot.current) scrollRoot.current.scrollTop = 0;
    if (page.count > 1 && (next || page.windowStart))
      send({ type: "scroll", offset: 0, reset: true });
  }

  function continueLoading() {
    if (loadingMore || pending) return;
    if (infinite) {
      send({ type: "scroll", offset: end });
    } else if (table.getCanNextPage()) {
      table.nextPage();
    } else if (page.hasMore) {
      send({ type: "more" });
    }
  }

  const moreError = page.moreError
    ? page.moreError === "too_large" || page.moreError === "too_many_pages"
      ? t(
          "안전한 조회 한도에 도달했습니다.",
          "The safe loading limit was reached.",
        )
      : page.moreError === "duplicate_id"
        ? t(
            "중복 환자 ID가 있어 다음 페이지를 추가할 수 없습니다.",
            "A duplicate patient ID prevents adding this page.",
          )
        : t(
            "다음 페이지를 불러오지 못했습니다.",
            "Could not load the next page.",
          )
    : "";

  return (
    <section className="panel directory" aria-label={tr("환자 목록")}>
      <div className="list-head">
        <h2>
          <Users />
          {tr("환자 목록")} <span>{page.count.toLocaleString()}</span>
        </h2>
        <div className="patient-list-actions">
          <Button
            variant="ghost"
            className="patient-scroll-toggle"
            aria-pressed={infinite}
            disabled={pending || loadingMore}
            aria-label={t("무한 스크롤", "Infinite scroll")}
            title={t("무한 스크롤", "Infinite scroll")}
            onClick={() => setMode(!infinite)}
          >
            <InfinityIcon aria-hidden="true" />
            <span>{t("스크롤", "Scroll")}</span>
          </Button>
          <Button
            variant="ghost"
            className="patient-sort"
            disabled={page.count < 2 || pending || loadingMore}
            onClick={table.getColumn("name")!.getToggleSortingHandler()}
          >
            {criteria.descending ? <ArrowUpAZ /> : <ArrowDownAZ />}
            {criteria.descending ? tr("이름 역순") : tr("이름순")}
          </Button>
        </div>
      </div>
      {page.total > page.loaded && (
        <p className="partial">
          {tr("서버 결과")} {page.total.toLocaleString()}
          {tr("명 중")} {page.loaded.toLocaleString()}
          {tr("명 로드됨")}
        </p>
      )}
      <div className={infinite ? "rows scrolling" : "rows"} ref={scrollRoot}>
        {first > 0 && (
          <div aria-hidden="true" style={{ height: first * rowHeight }} />
        )}
        {rows.map((row) => (
          <Button variant="ghost" data-native-control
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
          </Button>
        ))}
        {end > last && (
          <div
            aria-hidden="true"
            style={{ height: (end - last) * rowHeight }}
          />
        )}
        {canScrollLoad && (
          <div
            ref={sentinel}
            className="patient-scroll-sentinel"
            aria-hidden="true"
          />
        )}
      </div>
      {moreError && (
        <div className="patient-load-error" role="status">
          <span>{moreError}</span>
          {page.hasMore && (
            <Button
              variant="outline"
              size="sm"
              disabled={pending || loadingMore}
              onClick={continueLoading}
            >
              {tr("다시 시도")}
            </Button>
          )}
        </div>
      )}
      <div className="pagination">
        <span>
          {infinite
            ? `${end.toLocaleString()} / ${page.count.toLocaleString()}${tr("명")}`
            : `${rows.length ? start + 1 : 0}–${start + rows.length} / ${page.count.toLocaleString()}${tr("명")}`}
          {loadingMore && (
            <LoaderCircle
              className="patient-load-spinner"
              aria-label={t("불러오는 중", "Loading")}
            />
          )}
        </span>
        {infinite ? (
          page.hasMore &&
          !moreError && (
            <Button
              variant="outline"
              size="sm"
              disabled={pending || loadingMore}
              onClick={continueLoading}
            >
              {t("더 불러오기", "Load more")}
            </Button>
          )
        ) : (
          <div>
            <Button
              variant="outline"
              size="icon"
              aria-label={tr("이전 페이지")}
              disabled={!table.getCanPreviousPage() || pending || loadingMore}
              onClick={() => table.previousPage()}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label={
                page.hasMore && !table.getCanNextPage()
                  ? t("다음 FHIR 페이지", "Next FHIR page")
                  : tr("다음 페이지")
              }
              disabled={
                (!table.getCanNextPage() && !page.hasMore) ||
                pending ||
                loadingMore
              }
              onClick={continueLoading}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
