import {
  MyAppointment_State as State,
  type MyAppointments,
  MyBookingOffer_Action as Action,
  type MyBookingOffer,
  MyBookingRequestSchema,
  type MyBookingReceipt,
  type MyBookingRequest,
} from "../clinic_pb";
import { check } from "../clinicRpc";
import { instant, selfPage } from "./patientServices";
import { type PageTarget } from "../paging";

const states = [
  State.REQUESTED,
  State.CONFIRMED,
  State.CANCELLED,
  State.COMPLETED,
];

export function appointmentPage(reply: MyAppointments, target?: PageTarget) {
  const { appointments } = reply;
  const links = selfPage(
    reply,
    appointments,
    (r) => r.appointmentId,
    target,
    reply.offers.length > 0,
  );
  for (const row of appointments)
    check(
      row.version &&
        row.clinic.trim() &&
        row.service.trim() &&
        states.includes(row.state) &&
        (row.state === State.COMPLETED ||
          (!row.canRequestConfirmation && !row.confirmationReference)) &&
        (!row.confirmationReference || row.confirmationReference.trim()) &&
        instant(row.endsAt) > instant(row.startsAt),
    );
  check(reply.offers.length <= 20);
  const seen = new Set<string>();
  const offers = reply.offers.map((o) => {
    check(
      o.patientId === reply.patientId &&
        o.offerId.trim() &&
        !seen.has(o.offerId),
    );
    seen.add(o.offerId);
    check(
      [Action.BOOK, Action.MOVE, Action.CANCEL].includes(o.action) &&
        o.clinic.trim() &&
        o.service.trim() &&
        instant(o.endsAt) > instant(o.startsAt),
    );
    const old = appointments.find((a) => a.appointmentId === o.appointmentId);
    if (o.action === Action.BOOK)
      check(!o.appointmentId && !o.appointmentVersion);
    else
      check(
        old &&
          [State.CONFIRMED, State.REQUESTED].includes(old.state) &&
          old.version === o.appointmentVersion &&
          old.clinic === o.clinic &&
          old.service === o.service,
      );
    if (o.action === Action.CANCEL)
      check(
        !o.slotId &&
          !o.slotVersion &&
          old?.startsAt === o.startsAt &&
          old.endsAt === o.endsAt,
      );
    else
      check(
        o.slotId.trim() &&
          o.slotVersion &&
          (!old || instant(old.startsAt) !== instant(o.startsAt)),
      );
    return { offer: o, previous: old?.startsAt };
  });
  return {
    offers,
    kind: "appointments" as const,
    appointments,
    links,
  };
}
export function appointmentStatus(state: State, ko: boolean) {
  return (
    ko
      ? ["", "신청", "확정", "취소", "완료"]
      : ["", "Requested", "Confirmed", "Cancelled", "Completed"]
  )[state];
}

import { create, equals } from "@bufbuild/protobuf";
import {
  VisitConfirmationRequestSchema,
  type MyAppointment,
  type VisitConfirmationReceipt,
  type VisitConfirmationRequest,
} from "../clinic_pb";

export function canRequestVisit(row: MyAppointment) {
  return (
    row.state === State.COMPLETED &&
    row.canRequestConfirmation &&
    !row.confirmationReference &&
    !!row.patientId.trim() &&
    !!row.appointmentId.trim() &&
    row.version > 0
  );
}
export function visitRequest(row: MyAppointment, requestId: string) {
  check(canRequestVisit(row) && requestId.trim());
  return create(VisitConfirmationRequestSchema, {
    appointmentId: row.appointmentId,
    expectedVersion: row.version,
    requestId,
  });
}
export function visitReference(
  row: MyAppointment,
  q: VisitConfirmationRequest,
  receipt: VisitConfirmationReceipt,
) {
  check(
    receipt.patientId === row.patientId &&
      receipt.request &&
      receipt.reference.trim() &&
      equals(
        VisitConfirmationRequestSchema,
        visitRequest(row, q.requestId),
        q,
      ) &&
      equals(VisitConfirmationRequestSchema, q, receipt.request),
  );
  instant(receipt.receivedAt);
  return receipt.reference;
}

export function bookingRequest(o: MyBookingOffer, requestId: string) {
  check(requestId.trim());
  const {
    offerId,
    action,
    appointmentId,
    appointmentVersion,
    slotId,
    slotVersion,
  } = o;
  return create(MyBookingRequestSchema, {
    offerId,
    action,
    appointmentId,
    appointmentVersion,
    slotId,
    slotVersion,
    requestId,
  });
}

export function bookingResult(
  o: MyBookingOffer,
  q: MyBookingRequest,
  r: MyBookingReceipt,
) {
  const a = r.appointment;
  check(
    r.patientId === o.patientId &&
      r.request &&
      equals(MyBookingRequestSchema, q, r.request) &&
      equals(MyBookingRequestSchema, q, bookingRequest(o, q.requestId)) &&
      a &&
      a.patientId === o.patientId &&
      a.appointmentId.trim() &&
      (!o.appointmentId || a.appointmentId === o.appointmentId) &&
      a.version > o.appointmentVersion &&
      a.startsAt === o.startsAt &&
      a.endsAt === o.endsAt &&
      a.clinic === o.clinic &&
      a.service === o.service &&
      (o.action === Action.CANCEL
        ? a.state === State.CANCELLED
        : [State.REQUESTED, State.CONFIRMED].includes(a.state)),
  );
  return a;
}
