import { followUpFilter } from "./approvals.js";
export const followTypes = {
  overdue: {
    label: "Waiting 48h+",
    filter: followUpFilter,
    action: "Review reminder",
  },
  changes: {
    label: "Changes requested",
    filter: "Changes requested",
    action: "Read feedback",
  },
  approved: {
    label: "Approved",
    filter: "Approved",
    action: "Check scheduling",
  },
};
export function dailyTotals(rows) {
  const tasks = rows.flatMap((r) => r.tasks);
  const checked = tasks.filter((t) => t.checked).length;
  return {
    tasks: tasks.length,
    checked,
    clients: rows.length,
    remaining: rows.filter((r) => r.tasks.some((t) => !t.checked)).length,
    flagged: tasks.reduce((n, t) => n + (t.flagged || 0), 0),
  };
}
function priority(t) {
  return t.kind === "overdue"
    ? 0
    : t.kind === "changes"
      ? 1
      : t.flagged
        ? 2
        : 3;
}
function order(a, b) {
  return priority(a) - priority(b) || (a.oldest ?? 0) - (b.oldest ?? 0);
}
export function dailyRows(rows, query, filter) {
  const q = query.toLowerCase().trim();
  return rows
    .filter((r) => r.name.toLowerCase().includes(q))
    .map((r) => ({
      ...r,
      tasks: r.tasks
        .filter((t) =>
          filter === "checked"
            ? t.checked
            : !t.checked && (filter === "remaining" || t.kind === filter),
        )
        .sort(order),
    }))
    .filter((r) => r.tasks.length)
    .sort(
      (a, b) =>
        order(a.tasks[0], b.tasks[0]) ||
        a.name.localeCompare(b.name) ||
        a.ref.localeCompare(b.ref),
    );
}
export function timeLeft(data, ref, now = Date.now()) {
  const end = ref
    ? data.rows.find((r) => r.ref === ref)?.deadline
    : data.refreshAt;
  if (!ref && end === null) return Infinity;
  if (
    !Number.isFinite(end) ||
    !Number.isFinite(data.checkedAt) ||
    !Number.isFinite(data.start)
  )
    return 0;
  return end - data.checkedAt - Math.max(0, now - data.start);
}
// Check authorization before racing the UI timeout. A roster downgrade
// can be an HTTP 200, and remains authoritative after dismissal.
export async function followRequest(
  request,
  url,
  body,
  revoke,
  late,
  timeout = 15000,
) {
  let timer,
    expired = false;
  try {
    return await Promise.race([
      request(url, body)
        .then((result) => {
          if (
            url === "/api/clients" &&
            (!result?.agency || result.preview || result.readOnly)
          )
            throw Object.assign(Error("Agency access changed."), {
              status: 403,
            });
          if (expired && body && progressMatch(body, result)) late(body);
          return result;
        })
        .catch((error) => {
          if (error.status === 401 || error.status === 403) revoke();
          throw error;
        }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(Error("Follow-up timed out."));
        }, timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export function progressMatch(input, result) {
  return (
    !!result &&
    ["ref", "kind", "revision", "checked"].every((k) => input[k] === result[k])
  );
}
export function followMatch(row, task, result) {
  return (
    result?.ref === row.ref &&
    result.task?.kind === task.kind &&
    result.task?.revision === task.revision &&
    result.task?.checked === task.checked
  );
}
