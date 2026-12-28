import { preservesNotifications } from "./reportNotifications";
import { equals } from "@bufbuild/protobuf";
import { ReportInputSchema, ReportAddendumSchema } from "./clinic_pb";
import { pageRequest, pageLinks, type PageTarget } from "./paging";
import { check, owned, validValues, type clinicClients } from "./clinicRpc";
import { type BodyPanel, type Report } from "./clinic_pb";

export function unique<T>(rows: readonly T[], key: (row: T) => string) {
  const ids = new Set<string>();
  for (const row of rows) {
    const id = key(row);
    check(id.trim() && !ids.has(id));
    ids.add(id);
  }
}
export function currentPanel(
  selected: BodyPanel | undefined,
  rows: BodyPanel[],
) {
  return (
    !selected ||
    rows.some(
      (p) =>
        p.patientId === selected.patientId &&
        p.panelId === selected.panelId &&
        p.version === selected.version &&
        !p.voided,
    )
  );
}
export function currentReport(selected: Report | undefined, rows: Report[]) {
  return (
    !selected ||
    rows.some(
      (r) =>
        r.patientId === selected.patientId &&
        r.reportId === selected.reportId &&
        r.version === selected.version &&
        (r.input === selected.input ||
          (!!r.input &&
            !!selected.input &&
            equals(ReportInputSchema, r.input, selected.input))) &&
        (r.addenda === selected.addenda ||
          (r.addenda.length === selected.addenda.length &&
            r.addenda.every((a, i) =>
              equals(ReportAddendumSchema, a, selected.addenda[i]),
            ))) &&
        r.status === selected.status &&
        preservesNotifications(selected, r) &&
        r.contentVersion === selected.contentVersion &&
        r.acknowledgedVersion === selected.acknowledgedVersion &&
        r.acknowledgedAt === selected.acknowledgedAt,
    )
  );
}
export async function readPanels(
  c: ReturnType<typeof clinicClients>,
  patientId: string,
  target?: PageTarget,
) {
  const h = await c.body.list(
    { patientId, page: pageRequest(target) },
    c.options,
  );
  const links = pageLinks(h.patientId, h.panels.length, h.page, target);
  owned(patientId, [h, ...h.panels]);
  unique(h.panels, (p) => p.panelId);
  check(
    h.panels.every((p) => p.version && p.input && validValues(p.input.values)),
  );
  return { panels: h.panels, links };
}
type Client = ReturnType<typeof clinicClients>;
export async function readStudyPage(
  c: Client,
  patientId: string,
  target?: PageTarget,
) {
  const s = await c.imaging.listStudies(
    { patientId, page: pageRequest(target) },
    c.options,
  );
  owned(patientId, [s, ...s.studies]);
  unique(s.studies, (x) => x.studyUid);
  return {
    studies: s.studies,
    links: pageLinks(patientId, s.studies.length, s.page, target),
  };
}
export async function readReportPage(
  c: Client,
  patientId: string,
  studyUid: string,
  target?: PageTarget,
) {
  check(studyUid.trim());
  const r = await c.reports.listWorklist(
    { patientId, studyUid, page: pageRequest(target) },
    c.options,
  );
  owned(patientId, [r, ...r.reports]);
  unique(r.reports, (x) => x.reportId);
  check(r.reports.every((x) => x.version && x.input?.studyUid));
  // Unpaged older servers return all studies. A scoped response must match even if empty.
  if (r.page || r.studyUid)
    check(
      r.studyUid === studyUid &&
        r.reports.every((x) => x.input?.studyUid === studyUid),
    );
  const links = pageLinks(patientId, r.reports.length, r.page, target);
  return {
    reports: r.reports.filter((x) => x.input?.studyUid === studyUid),
    links,
  };
}
export async function readImaging(
  c: Client,
  patientId: string,
  studyUid: string,
) {
  const [detail, worklist] = await Promise.all([
    c.imaging.openStudy({ patientId, studyUid }, c.options),
    readReportPage(c, patientId, studyUid),
  ]);
  check(
    detail.study?.patientId === patientId &&
      detail.study.studyUid === studyUid &&
      detail.annotations.every(
        (a) => a.patientId === patientId && a.input?.studyUid === studyUid,
      ),
  );
  return { detail, worklist };
}
