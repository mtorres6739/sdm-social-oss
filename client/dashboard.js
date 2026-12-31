import {
  clientSummary,
  endsWithin,
  scheduleChecks,
  workspaceTitle,
} from "./summary.js";
import { commandItem } from "./command.js";
import { reasons } from "./health.js";
import { followUpHours, followUpFilter } from "./approvals.js";

export const coverageLabels = {
  continuing: "Continues beyond",
  ending: "Ends in window",
  empty: "No posts in window",
  check: "Check schedule",
  matches: "Profile holds",
};

export function coverageGroup(client, horizon) {
  if (client.matchState && client.matchState !== "confirmed") return "matches";
  if (!client.schedule || scheduleChecks(client)) return "check";
  if (!client.schedule.coverage[horizon].posts) return "empty";
  return endsWithin(client, horizon) ? "ending" : "continuing";
}

const posts = (n, label = "post") => n + " " + label + (n === 1 ? "" : "s");
const issueCount = (x) => (x.counts.Failed || 0) + (x.counts.Partial || 0);

// An operator can see several needs for one client. The default queue selects
// the highest-priority one, but a focused filter must open the matching work.
export function dashboardRows(items, horizon) {
  return items.map((x) => {
    const group = coverageGroup(x, horizon);
    const scheduled = x.schedule?.coverage[horizon].posts || 0;
    const n = x.counts;
    const health = x.health;
    const evidence = (keys) =>
      health && health.issues.filter((k) => keys.includes(k));
    const actions = {};
    const add = (key, reason, cta, page, filter = "", modal = "") => {
      actions[key] = { reason, cta, page, filter, modal };
    };
    if (group === "matches") {
      add(
        "matches",
        health?.issues.includes("invitation")
          ? "Waiting on invitation"
          : x.matchState === "pending"
            ? "Matches need sync"
            : x.matchState === "unassigned"
              ? "No assigned profile"
              : "Profile match needed",
        x.matchState === "pending" ? "Finish verification" : "Review match",
        "Calendar",
        "",
        "matches",
      );
      // Client names open the calendar. The separate match action still
      // opens the explicit ownership decision, never a planner.
      add("all", "Saved calendar", "Open calendar", "Calendar");
      return {
        client: x,
        actions,
        first: "matches",
        needs: ["matches"],
        group,
        scheduled: 0,
      };
    }
    if (issueCount(x))
      add(
        "issues",
        [n.Failed && n.Failed + " failed", n.Partial && n.Partial + " partial"]
          .filter(Boolean)
          .join(" · "),
        "Check posts",
        "All posts",
        ["Failed", "Partial"].filter((s) => n[s]),
      );
    const connections = evidence([
      "directory",
      "ownership",
      "status",
      "none",
      "reconnect",
    ]);
    const investigate = connections?.some(
      (k) => k === "directory" || k === "ownership",
    );
    if (connections?.length || x.reconnect || !x.channels.length)
      add(
        "connections",
        connections?.length
          ? reasons({ ...health, issues: connections })
          : x.reconnect
            ? "Reconnect account"
            : "No connected accounts",
        investigate ? "Check calendar" : "Manage accounts",
        investigate ? "Calendar" : "Social accounts",
      );
    const diagnostics = evidence([
      "absent",
      "media",
      "hidden",
      "omitted",
      "undated",
    ]);
    if (diagnostics?.length)
      add(
        "diagnostics",
        reasons({ ...health, issues: diagnostics }),
        "Check calendar",
        "Calendar",
      );
    if (group === "check") {
      if (!x.schedule)
        add("check", "Invalid timezone", "Check settings", "Settings");
      else
        add(
          "check",
          posts(scheduleChecks(x)) + " to verify",
          x.schedule.excluded ? "Check schedule" : "Check dates",
          "All posts",
          "Scheduled",
        );
    }
    if (x.approvals.due)
      add(
        "overdue",
        posts(x.approvals.due) +
          " waiting " +
          followUpHours +
          "h+ · oldest " +
          x.approvals.oldestHours +
          "h",
        "Follow up",
        "Approvals",
        followUpFilter,
      );
    if (n["Changes requested"])
      add(
        "revisions",
        posts(n["Changes requested"], "revision"),
        "See revisions",
        "Approvals",
        "Changes requested",
      );
    if (n.Approved)
      add(
        "approved",
        x.unready
          ? x.unready + " approved, not ready"
          : n.Approved + " approved",
        "See approved",
        "Approvals",
        "Approved",
      );
    if (group === "empty")
      add(
        "empty",
        "No posts in " + horizon + " days",
        "Plan month",
        "Calendar",
        "",
        "month",
      );
    if (group === "ending")
      add(
        "ending",
        "Ends " + labelDate(x.schedule.last),
        "Plan month",
        "Calendar",
        "",
        "month",
      );
    const needs = urgency
      .filter((key) => actions[key])
      .sort((a, b) => rank(x, a) - rank(x, b));
    const first = needs[0];
    if (n["In review"])
      add(
        "review",
        n["In review"] + " in review",
        "See reviews",
        "Approvals",
        "In review",
      );
    if (scheduled)
      add(
        "scheduled",
        posts(scheduled) + " scheduled",
        "See schedule",
        "Calendar",
        "Scheduled",
      );
    if (group === "continuing")
      add(
        "continuing",
        "Continues past " + horizon + " days",
        "See schedule",
        "Calendar",
        "Scheduled",
      );
    if (n.Draft)
      add(
        "drafts",
        posts(n.Draft, "draft"),
        "Open drafts",
        "All posts",
        "Draft",
      );
    add(
      "all",
      !x.schedule
        ? "Check timezone"
        : scheduleChecks(x) && !scheduled
          ? "Schedule unverified"
          : posts(scheduled) + " scheduled",
      "Open calendar",
      "Calendar",
    );
    return { client: x, actions, first, needs, group, scheduled };
  });
}

const urgency = [
  "matches",
  "issues",
  "check",
  "connections",
  "overdue",
  "revisions",
  "approved",
  "diagnostics",
  "empty",
  "ending",
];
// Count work categories, not posts, search shortcuts or coverage aliases.
function rank(client, key) {
  if (key === "approved" && client.unready)
    return urgency.indexOf("overdue") - 0.5;
  return key === "review" ? urgency.length : urgency.indexOf(key);
}
export function taskCount(rows) {
  return rows.reduce((sum, row) => sum + row.needs.length, 0);
}

export function queueIntent(task, index, view, primary) {
  const { client, key, date, action } = task;
  return {
    id: client.id,
    name: client.name,
    ...(client.health
      ? {
          ref: client.health.id,
          sourceName: client.sourceName,
          match: client.matchState,
          assignment: client.health.assignment,
          destinationFilter: JSON.stringify(action.filter),
        }
      : {}),
    key,
    index,
    date,
    horizon: view.horizon,
    day: key === "scheduled" ? view.day : null,
    primary: primary && view.filter === "priority",
    ...(primary && compound[view.filter] ? { scope: view.filter } : {}),
    page: action.page,
    modal: action.modal,
  };
}
export function queueDestination(action, readOnly) {
  if (readOnly && action.modal === "month")
    return { ...action, cta: "Open calendar", modal: "" };
  return action;
}

// Re-derive routes from the workspace actually fetched. A stale click must not
// open a planner, a different day's work, or a now-resolved approval filter.
export function freshQueueAction(client, intent, now = new Date(), row = null) {
  if (
    !client ||
    client.id !== intent.id ||
    workspaceTitle(client.name) !== (intent.sourceName ?? intent.name) ||
    (intent.ref &&
      (row?.id !== intent.ref ||
        (row.match || null) !== (client.matchState || null))) ||
    client.demo ||
    client.agencyOnly
  )
    return null;
  // The server knows cross-client ownership. Re-evaluate the clock locally:
  // a delayed response may cross midnight, a posting slot or the 48h mark.
  let [item] = clientSummary([client], now);
  if (intent.ref) {
    const selected = commandItem(row, { ...client, healthRef: intent.ref });
    if (row.summary) {
      selected.schedule = item.schedule;
      selected.approvals = item.approvals;
      selected.unready = item.unready;
    }
    item = selected;
  }
  return currentQueueAction(item, intent);
}

// A client reply may arrive after a newer queue snapshot. Recheck the
// operator's exact route against both, not just the last network response.
export function currentQueueAction(item, intent) {
  if (
    !item ||
    item.id !== intent.id ||
    item.name !== intent.name ||
    (intent.ref &&
      (item.health?.id !== intent.ref ||
        item.sourceName !== intent.sourceName ||
        item.matchState !== intent.match ||
        item.health.assignment !== intent.assignment))
  )
    return null;
  const rows = dashboardRows([item], intent.horizon);
  const [current] = workQueue(rows, intent.scope || intent.key, "", intent.day);
  if (
    !current ||
    current.key !== intent.key ||
    current.date !== intent.date ||
    current.action.page !== intent.page ||
    current.action.modal !== intent.modal ||
    (intent.ref &&
      JSON.stringify(current.action.filter) !== intent.destinationFilter) ||
    (intent.primary && current.first !== intent.key)
  )
    return null;
  return current.action;
}
// Combined views pick one real, revalidatable action per client rather
// than adding up overlapping categories. Non-overdue reviews are not urgent.
const compound = {
  risks: (row) =>
    row.actions.empty ? "empty" : row.actions.ending ? "ending" : null,
  approvals: (row) =>
    row.needs.find((k) => ["overdue", "approved", "revisions"].includes(k)) ||
    (row.actions.review ? "review" : null),
};
export function workQueue(rows, filter, query = "", day = null) {
  const needle = query.toLowerCase().trim();
  const result = [];
  for (const row of rows) {
    const { client: x, actions, first } = row;
    if (!x.name.toLowerCase().includes(needle)) continue;
    const key =
      filter === "priority"
        ? first
        : compound[filter]
          ? compound[filter](row)
          : filter;
    const action = actions[key];
    if (!action) continue;
    let date = null;
    if (day !== null) {
      if (key !== "scheduled" || !x.schedule?.daily[day]) continue;
      date = calendarDay(x.schedule.start, day);
    } else if (key === "scheduled" || key === "continuing")
      date = x.schedule.next;
    else if (key === "empty") date = x.schedule.start;
    else if (key === "ending") date = calendarDay(x.schedule.last, 1);
    const count =
      key === "revisions"
        ? x.counts["Changes requested"]
        : key === "approved"
          ? x.unready || x.counts.Approved
          : key === "issues"
            ? issueCount(x)
            : key === "overdue"
              ? x.approvals.due
              : key === "review"
                ? x.approvals.count
                : key === "scheduled"
                  ? day === null
                    ? row.scheduled
                    : x.schedule.daily[day]
                  : 0;
    result.push({
      ...row,
      key,
      action,
      date,
      count,
      reason:
        day !== null ? posts(count) + " · " + labelDate(date) : action.reason,
    });
  }
  return result.sort(
    (a, b) =>
      (filter === "priority" || compound[filter]
        ? rank(a.client, a.key) - rank(b.client, b.key)
        : 0) ||
      (a.key === "overdue" && b.key === "overdue"
        ? b.client.approvals.oldestHours - a.client.approvals.oldestHours
        : 0) ||
      (a.key === "ending" && b.key === "ending"
        ? a.client.schedule.last.localeCompare(b.client.schedule.last)
        : 0) ||
      b.count - a.count ||
      a.client.name.localeCompare(b.client.name) ||
      a.client.id.localeCompare(b.client.id),
  );
}

export const calendarDay = (start, day) =>
  new Date(Date.parse(start) + day * 86400000).toISOString().slice(0, 10);
export const labelDate = (date) =>
  new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
export function agencyOverview(items, horizon) {
  const rows = dashboardRows(items, horizon);
  const groups = { continuing: 0, ending: 0, empty: 0, check: 0 };
  const days = Array(horizon).fill(0);
  let scheduled = 0,
    review = 0,
    overdue = 0,
    issues = 0,
    withPosts = 0,
    connected = 0;
  const starts = new Set();
  for (const row of rows) {
    const x = row.client;
    groups[row.group] = (groups[row.group] || 0) + 1;
    if (row.group === "matches") continue;
    issues += issueCount(x);
    review += x.approvals.count;
    overdue += x.approvals.due;
    if (x.channels.length) connected++;
    scheduled += row.scheduled;
    if (row.scheduled) withPosts++;
    if (!x.schedule) continue;
    starts.add(x.schedule.start);
    for (let day = 0; day < horizon; day++) days[day] += x.schedule.daily[day];
  }
  return {
    rows,
    groups,
    days,
    scheduled,
    withPosts,
    connected,
    review,
    overdue,
    issues,
    start: starts.size === 1 ? [...starts][0] : null,
  };
}
