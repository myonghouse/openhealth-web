import { check } from "./clinicRpc";
import type { ChartPageInfo } from "./clinic_pb";

export const pageSize = 100;
export type PageTarget = {
  patientId: string;
  number: number;
  token: string;
  snapshotId: string;
};
export type PageLinks = {
  number: number;
  previous?: PageTarget;
  next?: PageTarget;
};
export function pageRequest(target?: PageTarget) {
  return {
    limit: pageSize,
    token: target?.token ?? "",
    snapshotId: target?.snapshotId ?? "",
  };
}
export function pageLinks(
  patientId: string,
  count: number,
  info?: ChartPageInfo,
  target?: PageTarget,
): PageLinks | undefined {
  check(patientId.trim() && (!target || target.patientId === patientId));
  // Older servers can still return an unpaged first response.
  if (!info) {
    check(!target);
    return;
  }
  const { number, snapshotId, previousToken, nextToken } = info;
  check(
    snapshotId.trim() &&
      number === (target?.number ?? 1) &&
      (!target || snapshotId === target.snapshotId),
  );
  check(count <= pageSize && (count > 0 || (number === 1 && !nextToken)));
  check(
    number > 1 === !!previousToken &&
      (!nextToken || (nextToken !== previousToken && number < 0xffffffff)),
  );
  const link = (token: string, delta: number) => {
    if (!token) return;
    check(token.trim() && token !== target?.token);
    return { patientId, token, number: number + delta, snapshotId };
  };
  return {
    number,
    previous: link(previousToken, -1),
    next: link(nextToken, 1),
  };
}
