export const kinds = {
  ready: "Ready",
  reapprove: "New approval",
  exception: "Exceptions",
  later: "Later",
};
export const todayLabels = {
  planned: "Planned",
  approved: "Approved",
  scheduled: "Scheduled",
  published: "Published",
};
export function workTotals(rows) {
  const totals = {
    planned: 0,
    approved: 0,
    scheduled: 0,
    published: 0,
    included: 0,
  };
  for (const row of rows)
    if (row.today) {
      totals.included++;
      for (const k of Object.keys(todayLabels)) totals[k] += row.today[k];
    }
  return totals;
}
// Compare actual instants across time zones, never wall-clock strings.
// Within a priority band, surface known 14-day gaps before equal deadlines.
export function workList(data, query, filter) {
  const clients = data.rows.filter((r) =>
    r.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const jobs = clients.flatMap((row) =>
    (row.tasks || []).map((task) => {
      const soon =
        task.at > data.checkedAt + 60000 &&
        task.at <= data.checkedAt + 86400000;
      const rank = soon
        ? 0
        : task.kind === "exception"
          ? 1
          : task.kind === "later"
            ? 4
            : row.upcoming === 0
              ? 2
              : 3;
      return { row, task, rank };
    }),
  );
  const counts = {
    all: jobs.length,
    ready: 0,
    reapprove: 0,
    exception: 0,
    later: 0,
  };
  for (const j of jobs) counts[j.task.kind]++;
  const checks = clients.filter((r) => !r.today || r.retired > 0);
  const byClient = filter === "today" || filter === "checks";
  const rows = byClient
    ? (filter === "checks" ? checks : clients)
        .map((row) => ({ row }))
        .sort((a, b) => a.row.name.localeCompare(b.row.name))
    : jobs
        .filter(({ task }) => filter === "all" || task.kind === filter)
        .sort(
          (a, b) =>
            a.rank - b.rank ||
            (a.task.at ?? Infinity) - (b.task.at ?? Infinity) ||
            Number(b.row.upcoming === 0) - Number(a.row.upcoming === 0) ||
            a.row.name.localeCompare(b.row.name) ||
            a.task.number - b.task.number,
        );
  return {
    counts,
    rows,
    byClient,
    checks: checks.length,
    clients: clients.length,
  };
}
export function samePreflight(row, task, detail) {
  const i = detail?.item;
  return (
    !!i &&
    row.context === detail.context &&
    row.ref === detail.ref &&
    i.name === row.name &&
    i.zone === row.zone &&
    i.key === task.key &&
    i.kind === task.kind &&
    i.at === task.at &&
    i.proposed === task.when &&
    i.changed === task.changed &&
    i.actionable === ["ready", "reapprove"].includes(task.kind) &&
    i.number === task.number &&
    !!detail.proof &&
    Number.isSafeInteger(detail.checkedAt) &&
    Number.isSafeInteger(detail.expires)
  );
}
export function timeLeft(data, elapsed) {
  return data.expires - data.checkedAt - Math.max(0, elapsed - data.start);
}
