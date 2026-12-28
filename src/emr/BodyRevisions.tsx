import { useState } from "react";
import { useLocale } from "@/i18n";
import { Button } from "@/components/ui/button";
import { metrics } from "./clinicRpc";
import {
  BodyValue_Metric as Metric,
  BodyValue_Region as Region,
  type BodyPanel,
} from "./clinic_pb";
import { targetKeys } from "./trends/BodyTrends";
import type { RevisionPage } from "./bodyRevisionModel";
import { ChartPager } from "./ChartPager";
import type { PageTarget } from "./paging";

export function BodyRevisions({
  page,
  go,
  close,
}: {
  page: RevisionPage;
  go: (target: PageTarget) => void;
  close: () => void;
}) {
  const ko = useLocale() === "ko",
    [index, setIndex] = useState(0);
  return (
    <section
      aria-label={ko ? "측정 버전 비교" : "Measurement comparison"}
      className="grid gap-2"
    >
      <strong>
        {page.current.panelId} · {page.current.input!.measuredAt}
      </strong>
      <ChartPager
        links={page.links}
        go={go}
        listLabel={ko ? "정정 이력 페이지" : "Revision pages"}
      />
      {page.prior.length > 0 ? (
        <>
          <label>
            {ko ? "이전 측정 버전" : "Previous measurement version"}{" "}
            <select
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {page.prior.map((row, i) => (
                <option key={row.version} value={i}>
                  v{row.version} · {row.recordedAt} {row.reason}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            <MeasurementValues
              panel={page.prior[index]}
              label={ko ? "이전 저장본" : "Previous"}
            />
            <MeasurementValues
              panel={page.current}
              label={ko ? "현재 저장본" : "Current saved"}
            />
          </div>
        </>
      ) : (
        <p>{ko ? "이전 버전 없음" : "No prior revision"}</p>
      )}
      <Button variant="outline" onClick={close}>
        {ko ? "이력 닫기" : "Close history"}
      </Button>
    </section>
  );
}
export function MeasurementValues({
  panel,
  label,
}: {
  panel: BodyPanel;
  label: string;
}) {
  const ko = useLocale() === "ko";
  return (
    <div>
      <strong>
        {label} v{panel.version}
      </strong>
      {panel.voided ? (
        <p>{ko ? "무효" : "Voided"}</p>
      ) : (
        panel.input!.values.map((v) => {
          const region = ko
            ? ["", "오른팔", "왼팔", "몸통", "오른다리", "왼다리"][v.region]
            : v.region
              ? Region[v.region]
              : "";
          return (
            <p key={v.metric + "-" + v.region}>
              {region} {ko ? metrics[v.metric] : Metric[v.metric]} ·{" "}
              {v.decimalValue} {v.unit}
            </p>
          );
        })
      )}
      {!panel.voided &&
        targetKeys.map(
          (key, i) =>
            panel.input![key] !== undefined && (
              <p key={key}>
                {
                  (ko
                    ? ["목표 체중", "체중 조절량", "지방 조절량", "근육 조절량"]
                    : [
                        "Target weight",
                        "Weight adjustment",
                        "Fat adjustment",
                        "Muscle adjustment",
                      ])[i]
                }{" "}
                · {panel.input![key]} kg
              </p>
            ),
        )}
      {panel.recordedAt && (
        <p>
          {ko ? "등록 시각" : "Recorded at"} · {panel.recordedAt}
        </p>
      )}
      {panel.reason && <p>{panel.reason}</p>}
    </div>
  );
}
