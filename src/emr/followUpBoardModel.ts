import { check } from "./clinicRpc";
import {
  type AssignedFollowUpPage,
  FollowUpTask_State as State,
} from "./clinic_pb";
import { clinicDate, validTask } from "./followUpModel";
import { pageLinks, pageSize, type PageTarget } from "./paging";
export type BoardFilter = { facilityId: string; assignee: string };
export function assignedPage(
  filter: BoardFilter,
  r: AssignedFollowUpPage,
  target?: PageTarget,
) {
  const { clinicDate: today, openCount, overdueCount, todayCount, page } = r;
  check(
    filter.facilityId.trim() &&
      r.facilityId === filter.facilityId &&
      r.assignee === filter.assignee &&
      clinicDate(today) &&
      page &&
      overdueCount + todayCount <= openCount,
  );
  const key = JSON.stringify([
    r.facilityId,
    r.assignee,
    today,
    openCount,
    overdueCount,
    todayCount,
  ]);
  const links = pageLinks(key, r.rows.length, page, target);
  const start = (page.number - 1) * pageSize;
  check(
    r.rows.length === Math.min(pageSize, openCount - start) &&
      !!page.nextToken === start + r.rows.length < openCount,
  );
  const ids = new Set<string>();
  let previous = "";
  const tasks = r.rows.map(({ facilityId, task }, i) => {
    check(
      facilityId === filter.facilityId &&
        task &&
        task.patientId.trim() &&
        task.state === State.OPEN &&
        validTask(task, task.patientId) &&
        !task.reason &&
        !task.eligibleVisits.length &&
        (!filter.assignee || task.assignee === filter.assignee) &&
        !ids.has(task.taskId) &&
        task.dueDate >= previous,
    );
    const position = start + i;
    check(
      position < overdueCount
        ? task.dueDate < today
        : position < overdueCount + todayCount
          ? task.dueDate === today
          : task.dueDate > today,
    );
    ids.add(task.taskId);
    previous = task.dueDate;
    return task;
  });
  return { tasks, links, today, openCount, overdueCount, todayCount };
}
