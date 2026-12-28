import { Button } from "@/components/ui/button";
import { useLocale } from "@/i18n";
import type { PageLinks, PageTarget } from "./paging";
export function ChartPager({
  links,
  go,
  disabled,
  listLabel,
}: {
  links?: PageLinks;
  go: (target: PageTarget) => void;
  disabled?: boolean;
  listLabel?: string;
}) {
  const ko = useLocale() === "ko";
  if (!links || (!links.next && !links.previous)) return null;
  return (
    <nav
      aria-label={listLabel ?? (ko ? "차트 페이지" : "Chart pages")}
      className="flex flex-wrap items-center gap-2"
    >
      <Button
        type="button"
        variant="outline"
        disabled={disabled || !links.previous}
        onClick={() => links.previous && go(links.previous)}
      >
        {ko ? "이전 페이지" : "Previous page"}
      </Button>
      <span>
        {listLabel
          ? listLabel + " · " + links.number
          : ko
            ? links.number + "쪽 · 현재 페이지 기준 추세"
            : "Page " + links.number + " · trends on this page"}
      </span>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || !links.next}
        onClick={() => links.next && go(links.next)}
      >
        {ko ? "다음 페이지" : "Next page"}
      </Button>
    </nav>
  );
}
