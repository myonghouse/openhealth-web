import { check } from "./clinicRpc";
import {
  type ReceptionPage,
  ReceptionTicket_Stage as Stage,
} from "./clinic_pb";
import { clinicDate } from "./followUpModel";
import { instant } from "./patient/patientServices";
import { pageLinks, type PageTarget } from "./paging";

export type QueueScope = {
  facilityId: string;
  serviceDate: string;
  department: string;
};
export const validQueueScope = (s: QueueScope) =>
  !!s.facilityId.trim() && clinicDate(s.serviceDate);
export function queuePage(
  s: QueueScope,
  reply: ReceptionPage,
  target?: PageTarget,
) {
  check(
    validQueueScope(s) &&
      reply.facilityId === s.facilityId &&
      reply.serviceDate === s.serviceDate &&
      reply.department === s.department &&
      reply.page,
  );
  const links = pageLinks(
    JSON.stringify([s.facilityId, s.serviceDate, s.department]),
    reply.tickets.length,
    reply.page,
    target,
  );
  const seen = new Set<number>();
  for (const r of reply.tickets) {
    check(
      r.facilityId === s.facilityId &&
        r.serviceDate === s.serviceDate &&
        r.department.trim() &&
        (!s.department || r.department === s.department) &&
        r.ticketNumber > 0 &&
        !seen.has(r.ticketNumber) &&
        [Stage.WAITING, Stage.IN_VISIT, Stage.CHECKOUT].includes(r.stage),
    );
    instant(r.checkedInAt);
    seen.add(r.ticketNumber);
  }
  return { links, rows: reply.tickets };
}
