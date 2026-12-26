import type { Kind } from "./clinical";
export function synthetic(kind: Kind, id: string) {
  const index = Number(id.split("-")[1]) || 0;
  const korean = document.documentElement.lang === "ko";
  const t = (ko: string, en: string) => (korean ? ko : en);
  const records: Record<Kind, object[]> = {
    Encounter: [
      {
        type: [{ text: t("외래 경과 상담", "Follow-up visit") }],
        period: { start: "2026-10-20" },
        status: "finished",
      },
      {
        type: [{ text: t("정기 건강 검진", "Routine check-up") }],
        period: { start: "2026-09-02" },
        status: "finished",
      },
    ],
    Observation: [
      ...Array.from({ length: 6 }, (_, i) => ({
        code: { text: t("맥박", "Pulse") },
        valueQuantity: { value: 65 + ((index + i * 7) % 13), unit: "/min" },
        effectiveDateTime: "2026-10-" + (20 - i),
        status: "final",
      })),
      {
        code: { text: t("체중", "Weight") },
        valueQuantity: { value: 56 + (index % 19), unit: "kg" },
        effectiveDateTime: "2026-10-20",
        status: "final",
      },
      {
        code: { text: t("체온", "Temperature") },
        valueQuantity: { value: 36.5, unit: "°C" },
        effectiveDateTime: "2026-10-20",
        status: "final",
      },
    ],
    Condition: [
      {
        code: { text: t("계절성 비염", "Seasonal rhinitis") },
        clinicalStatus: { text: "active" },
        recordedDate: "2026-09-02",
      },
    ],
    AllergyIntolerance:
      index % 2
        ? [
            {
              code: { text: t("페니실린", "Penicillin") },
              clinicalStatus: { text: "active" },
              recordedDate: "2026-09-02",
            },
          ]
        : [],
    MedicationRequest: [
      {
        medicationCodeableConcept: { text: t("비타민 D", "Vitamin D") },
        status: "completed",
        intent: "order",
        authoredOn: "2026-10-02",
      },
    ],
    DiagnosticReport: [
      {
        code: { text: t("일반 혈액 검사", "Complete blood count") },
        status: "final",
        issued: "2026-10-18T10:00:00Z",
        conclusion: t("합성 보고서 · 검토 완료", "Synthetic report reviewed"),
      },
    ],
    ImagingStudy: [
      {
        description: t("흉부 CT", "Chest CT"),
        started: "2026-10-11T09:00:00Z",
        status: "available",
        modality: [{ code: "CT" }],
      },
    ],
    ServiceRequest: [
      {
        code: { text: t("검사 결과 상담", "Results review") },
        authoredOn: "2026-10-20",
        status: "active",
        intent: "order",
      },
    ],
  };
  return {
    resourceType: "Bundle",
    type: "searchset",
    entry: records[kind].map((value, i) => ({
      resource: {
        resourceType: kind,
        id: "sample-" + id + "-" + i,
        [kind === "AllergyIntolerance" ? "patient" : "subject"]: {
          reference: "Patient/" + id,
        },
        ...value,
      },
    })),
  };
}
