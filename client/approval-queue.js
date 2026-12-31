import { followUpFilter } from "./approvals.js";
export const approvalFilters = {
  all: "All",
  ready: "Ready",
  assign: "Assign accounts",
  blocked: "Fix drafts",
  overdue: followUpFilter,
  changes: "Changes requested",
  waiting: "In review",
  approved: "Approved",
  textOnly: "Text only",
  paused: "Paused",
};
export function approvalRows(rows, query, filter) {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      r.name.toLowerCase().includes(q) && (filter === "all" || !!r[filter]),
  );
}
export function approvalAction(r, filter) {
  const active =
    filter === "all"
      ? r.overdue
        ? "overdue"
        : r.changes
          ? "changes"
          : ""
      : filter;
  switch (active) {
    case "overdue":
      return ["Follow up", followUpFilter];
    case "changes":
      return ["See changes", "Changes requested"];
    case "approved":
      return ["See approved", "Approved"];
    case "waiting":
      return ["See in review", "In review"];
    default:
      return ["Approvals", ""];
  }
}
export function approvalLine(r) {
  if (r.paused) return [r.reason + " · Paused"];
  const line = (...items) => items.filter(Boolean).join(" · ");
  const summary = [
    line(
      r.overdue && r.overdue + " waiting 48h+",
      r.changes &&
        r.changes +
          (r.changes === 1 ? " change requested" : " changes requested"),
      r.waiting && r.waiting + " in review",
      r.unknown && r.unknown + " unknown age",
      r.approved && r.approved + " approved",
    ),
    line(
      r.ready && r.ready + " ready",
      r.assign && r.assign + " to assign",
      r.blocked && r.blocked + " to fix",
      r.imported && r.imported + " imported",
    ),
    line(
      r.missing && r.missing + " missing destinations",
      r.textOnly && r.textOnly + " text only",
      r.mediaCheck && r.mediaCheck + " to check for media",
    ),
  ].filter(Boolean);
  return summary.length ? summary : ["No draft or approval work"];
}
export function approvalSelection(items, { posts, fill }) {
  const selected = items.filter((i) => posts.includes(i.key));
  const unassigned = selected.filter((i) => i.needs).length;
  const valid =
    posts.length > 0 &&
    posts.length <= 12 &&
    selected.length === posts.length &&
    selected.every((i) => !i.reasons.length) &&
    fill.length <= 12 &&
    !!unassigned === !!fill.length;
  return { valid, unassigned };
}
// Network evidence belongs to an operation, not a render. A late exact
// success can outlive a timeout or an older visibility generation. Return
// whether a visible status check needs to be refreshed, never a write.
export function recordReview(
  record,
  active,
  reply,
  { waiting, current, hidden },
) {
  if (record !== active || record.confirmed || !reviewMatches(record, reply))
    return false;
  record.confirmed = true;
  return !hidden && (!waiting || !current);
}
export function reviewMatches(record, reply) {
  return (
    reply?.saved === true &&
    record.operation === reply.operation &&
    record.revision === reply.revision &&
    record.ref === reply.ref &&
    record.count === reply.count
  );
}
