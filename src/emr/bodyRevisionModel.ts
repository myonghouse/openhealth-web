import type { BodyPanel, BodyRevisions } from "./clinic_pb";
import { check, validValues } from "./clinicRpc";
import { pageLinks, type PageTarget } from "./paging";

export type RevisionPage = {
  current: BodyPanel;
  prior: BodyPanel[];
  links: ReturnType<typeof pageLinks>;
};
export function revisionPage(
  reply: BodyRevisions,
  current: BodyPanel,
  target?: PageTarget,
  previous?: RevisionPage,
): RevisionPage {
  const input = current.input;
  check(
    input &&
      current.version &&
      current.patientId &&
      current.panelId &&
      reply.patientId === current.patientId &&
      reply.panelId === current.panelId &&
      reply.currentVersion === current.version &&
      reply.page,
  );
  const links = pageLinks(
    current.patientId,
    reply.prior.length,
    reply.page,
    target,
  );
  let ceiling = current.version;
  for (const r of reply.prior) {
    const v = r.input;
    check(
      r.patientId === current.patientId &&
        r.panelId === current.panelId &&
        r.version > 0 &&
        r.version < ceiling &&
        v &&
        v.source === input.source &&
        v.deviceId === input.deviceId &&
        v.testId === input.testId &&
        v.measuredAt === input.measuredAt &&
        v.screeningId === input.screeningId &&
        v.visitId === input.visitId &&
        validValues(v.values),
    );
    ceiling = r.version;
  }
  if (target) {
    check(
      previous &&
        previous.current === current &&
        previous.links &&
        previous.prior.length &&
        reply.prior.length,
    );
    const forward = target.number > previous.links.number;
    check(
      forward
        ? target === previous.links.next &&
            reply.prior[0].version < previous.prior.at(-1)!.version
        : target === previous.links.previous &&
            ceiling > previous.prior[0].version,
    );
  }
  return { current, prior: reply.prior, links };
}
