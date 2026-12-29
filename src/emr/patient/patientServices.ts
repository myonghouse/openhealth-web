import { check, owned } from "../clinicRpc";
import { unique } from "../clinicCollections";
import { pageLinks, type PageTarget } from "../paging";
import { clinicDate } from "../followUpModel";
import {
  type MyMessages,
  type ChartPageInfo,
  type MyReleases,
  MyRelease_Kind as Kind,
  MyRelease_Action as Action,
} from "../clinic_pb";

export function instant(value: string) {
  check(
    clinicDate(value.slice(0, 10)) &&
      /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
        value,
      ),
  );
  const time = Date.parse(value);
  check(Number.isFinite(time));
  return time;
}

export function selfPage<T extends { patientId: string }>(
  reply: { patientId: string; page?: ChartPageInfo },
  rows: T[],
  key: (r: T) => string,
  target?: PageTarget,
  hasChoices = false,
) {
  check(reply.page && reply.patientId.trim());
  const count = rows.length || (hasChoices ? 1 : 0);
  const links = pageLinks(reply.patientId, count, reply.page, target);
  owned(reply.patientId, rows);
  unique(rows, key);
  return links;
}

export function inboxPage(reply: MyMessages, target?: PageTarget) {
  const messages = reply.messages;
  const links = selfPage(reply, messages, (m) => m.messageId, target);
  for (const m of messages) {
    check(m.sender.trim() && m.subject.trim() && m.text.trim());
    instant(m.releasedAt);
  }
  return { kind: "messages" as const, messages, links };
}

export function releasePage(reply: MyReleases, target?: PageTarget) {
  const links = selfPage(reply, reply.events, (r) => r.eventId, target);
  const events = reply.events.map((r) => {
    check(
      [Kind.MEASUREMENT, Kind.REPORT].includes(r.kind) &&
        [Action.RELEASED, Action.WITHDRAWN].includes(r.action) &&
        r.version > 0,
    );
    instant(r.occurredAt);
    return {
      id: r.eventId,
      report: r.kind === Kind.REPORT,
      withdrawn: r.action === Action.WITHDRAWN,
      version: r.version,
      at: r.occurredAt,
    };
  });
  return { kind: "releases" as const, events, links };
}
