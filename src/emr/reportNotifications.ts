import { equals } from "@bufbuild/protobuf";
import {
  NotificationSchema,
  type Notification,
  type Report,
} from "./clinic_pb";

export function hasCurrentNotification(r: Report) {
  return (
    r.contentVersion > 0 &&
    r.contentVersion <= r.version &&
    r.notifications.some(
      (n) =>
        n.contentVersion === r.contentVersion &&
        n.recipient.trim() &&
        n.channel.trim() &&
        n.sentAt.trim() &&
        n.requestId.trim(),
    )
  );
}

export function preservesNotifications(
  saved: Report,
  reply: Report,
  sent?: Notification,
) {
  const before = saved.notifications,
    after = reply.notifications;
  if (
    after.length !== before.length + Number(!!sent) ||
    (before !== after &&
      !before.every((n, i) => equals(NotificationSchema, n, after[i])))
  )
    return false;
  if (!sent) return true;
  return (
    reply.version > saved.version &&
    saved.contentVersion > 0 &&
    sent.contentVersion === saved.contentVersion &&
    !!sent.requestId.trim() &&
    !!sent.recipient.trim() &&
    !!sent.channel.trim() &&
    !!sent.sentAt.trim() &&
    !before.some((n) => n.requestId === sent.requestId) &&
    equals(NotificationSchema, sent, after[before.length]) &&
    saved.acknowledgedAt === reply.acknowledgedAt &&
    saved.acknowledgedBy === reply.acknowledgedBy &&
    saved.acknowledgedVersion === reply.acknowledgedVersion
  );
}
