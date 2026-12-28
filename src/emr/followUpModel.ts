import { create } from "@bufbuild/protobuf";
import {
  FollowUpChange_Action as Action,
  FollowUpSource_Kind as Kind,
  FollowUpTask_State as State,
  FollowUpChangeSchema,
  type FollowUpList,
  type FollowUpTask,
  type FollowUpSource,
  type FollowUpChange,
} from "./clinic_pb";
import { check } from "./clinicRpc";
export function clinicDate(s: string) {
  return (
    /^[1-9]\d{3}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
export const sourceKey = (s: FollowUpSource) =>
  JSON.stringify([s.kind, s.recordId, s.version]);
function validSource(s: FollowUpSource | undefined, patient: string) {
  return (
    !!s &&
    s.patientId === patient &&
    [Kind.SCREENING, Kind.IMAGING_REPORT].includes(s.kind) &&
    s.recordId.trim() &&
    s.version > 0
  );
}
export function validTask(row: FollowUpTask, patient: string) {
  return (
    (row.state === State.COMPLETED
      ? !!row.visitId && row.visitId === row.visitId.trim()
      : !row.visitId) &&
    (row.state === State.OPEN || !row.eligibleVisits.length) &&
    row.eligibleVisits.every(
      (v) =>
        v.patientId === patient &&
        v.visitId &&
        v.visitId === v.visitId.trim() &&
        clinicDate(v.visitDate),
    ) &&
    new Set(row.eligibleVisits.map((v) => v.visitId)).size ===
      row.eligibleVisits.length &&
    row.patientId === patient &&
    row.taskId.trim() &&
    row.version &&
    validSource(row.source, patient) &&
    row.assignee.trim() &&
    clinicDate(row.dueDate) &&
    (row.state === State.OPEN ||
      (row.state === State.CANCELLED && row.reason.trim()) ||
      (row.state === State.COMPLETED && row.visitId.trim()))
  );
}
export function validateList(list: FollowUpList, patient: string) {
  check(
    patient &&
      list.patientId === patient &&
      clinicDate(list.clinicDate) &&
      list.sources.every((s) => validSource(s, patient)) &&
      list.tasks.every((t) => validTask(t, patient)),
  );
  check(
    new Set(list.sources.map((s) => JSON.stringify([s.kind, s.recordId])))
      .size === list.sources.length &&
      new Set(list.tasks.map((t) => t.taskId)).size === list.tasks.length,
  );
  return list;
}
export function totals(list: FollowUpList) {
  return {
    late: list.tasks.filter(
      (t) => t.state === State.OPEN && t.dueDate < list.clinicDate,
    ).length,
    pending: list.sources.filter((s) => !s.acknowledged).length,
    unsent: list.sources.filter((s) => !s.notified).length,
  };
}
export function makeChange(
  source: FollowUpSource,
  task: FollowUpTask | undefined,
  action: Action,
  fields: {
    assignee: string;
    dueDate: string;
    visitId: string;
    reason: string;
  },
) {
  const schedule = action === Action.SCHEDULE || action === Action.RESCHEDULE;
  check(validSource(source, source.patientId) && !!source.patientId);
  check(
    action === Action.SCHEDULE
      ? !task
      : task?.state === State.OPEN &&
          task.source &&
          sourceKey(task.source) === sourceKey(source) &&
          validTask(task, source.patientId),
  );
  check(
    [
      Action.SCHEDULE,
      Action.RESCHEDULE,
      Action.COMPLETE,
      Action.CANCEL,
    ].includes(action),
  );
  const reason = [Action.CANCEL, Action.RESCHEDULE].includes(action)
    ? fields.reason.trim()
    : "";
  check(![Action.CANCEL, Action.RESCHEDULE].includes(action) || reason);
  check(!schedule || (clinicDate(fields.dueDate) && fields.assignee.trim()));
  check(
    action !== Action.COMPLETE ||
      task?.eligibleVisits.some((v) => v.visitId === fields.visitId),
  );
  return create(FollowUpChangeSchema, {
    source,
    action,
    revision: {
      patientId: source.patientId,
      requestId: crypto.randomUUID(),
      expectedVersion: task?.version ?? 0,
      reason,
    },
    taskId: task?.taskId,
    assignee: schedule ? fields.assignee.trim() : undefined,
    dueDate: schedule ? fields.dueDate : undefined,
    visitId: action === Action.COMPLETE ? fields.visitId.trim() : undefined,
  });
}
export function applyChange(
  list: FollowUpList,
  c: FollowUpChange,
  r: FollowUpTask,
) {
  const old = list.tasks.find((x) => x.taskId === r.taskId);
  const state =
    c.action === Action.CANCEL
      ? State.CANCELLED
      : c.action === Action.COMPLETE
        ? State.COMPLETED
        : State.OPEN;
  check(
    c.revision &&
      c.revision.patientId === list.patientId &&
      c.source &&
      c.source.patientId === list.patientId &&
      (c.action !== Action.COMPLETE ||
        old?.eligibleVisits.some(
          (v) => v.patientId === list.patientId && v.visitId === c.visitId,
        )) &&
      validTask(r, list.patientId) &&
      r.source &&
      sourceKey(r.source) === sourceKey(c.source) &&
      r.state === state &&
      (![Action.CANCEL, Action.RESCHEDULE].includes(c.action) ||
        (!!c.revision.reason.trim() && r.reason === c.revision.reason)) &&
      r.version > c.revision.expectedVersion,
  );
  check(
    c.action !== Action.SCHEDULE
      ? old?.source &&
          sourceKey(old.source) === sourceKey(c.source) &&
          r.taskId === c.taskId &&
          old?.version === c.revision.expectedVersion &&
          old.state === State.OPEN
      : !old &&
          !c.taskId &&
          c.revision.expectedVersion === 0 &&
          list.sources.some((s) => sourceKey(s) === sourceKey(c.source!)),
  );
  check(
    r.assignee === (c.assignee || old?.assignee) &&
      r.dueDate === (c.dueDate || old?.dueDate) &&
      r.visitId === c.visitId,
  );
  return {
    ...list,
    tasks: [r, ...list.tasks.filter((x) => x.taskId !== r.taskId)],
  };
}
