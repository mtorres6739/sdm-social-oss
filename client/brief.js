import { analyticsSnapshot, monthName } from "./analytics.js";
import { calendarPosts, localNow, readiness } from "./planning.js";
import { captionIssue } from "./brand.js";
import {
  clientSummary,
  horizons,
  scheduleChecks,
  workspaceTitle,
} from "./summary.js";
import { dashboardRows, queueIntent, workQueue } from "./dashboard.js";

const quantity = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");
const reject = (message, status) => {
  throw Object.assign(Error(message), { status });
};

// Work from the same approved records as the scheduler. Count overlapping
// checks independently, without returning captions, rules, or account IDs.
function approvalChecks(c, now, validZone) {
  let dates = 0,
    channels = 0,
    copy = 0;
  for (const p of calendarPosts(c)) {
    if (p.status !== "Approved") continue;
    const { needsTime, needsChannel } = readiness(c, p, now.getTime());
    if (validZone && needsTime) dates++;
    if (needsChannel) channels++;
    if (captionIssue(c, p.caption)) copy++;
  }
  return [
    dates && quantity(dates, "date issue"),
    channels && quantity(channels, "destination issue"),
    copy && quantity(copy, "copy restriction"),
  ]
    .filter(Boolean)
    .join(" · ");
}

function guidance(key, c, x, horizon, now) {
  const n = x.counts;
  switch (key) {
    case "issues":
      return [
        n.Partial ? "Check partial delivery first" : "Investigate failed posts",
        n.Partial
          ? "Check which destinations already received each post before considering a retry. A partial status does not identify the failed network."
          : "Inspect the provider record and the selected accounts before considering a retry.",
        "All dates",
      ];
    case "connections":
      return [
        x.reconnect ? "Restore account access" : "Check posting destinations",
        x.reconnect
          ? "Confirm the account owner before reconnecting. Then recheck the destinations on approved posts."
          : "Verify the posting profile belongs to this client before adding a channel.",
        x.reconnect
          ? quantity(
              c.accounts.filter((a) => a.status === "Reconnect").length,
              "account",
            ) + " flagged"
          : "No active channels",
      ];
    case "check":
      return !x.schedule
        ? [
            "Verify the client time zone",
            "Confirm the time zone before using calendar dates to plan more posts.",
          ]
        : [
            "Check schedule dates",
            "Check elapsed, missing or ambiguous local times before treating a date as an opening.",
          ];
    case "overdue":
      return [
        "Prepare a review reminder",
        "Check the outstanding posts and review link. Read the reminder before sending it yourself.",
        x.approvals.unknown
          ? quantity(x.approvals.unknown, "unknown request time") + " excluded"
          : null,
      ];
    case "revisions":
      return [
        "Revise before adding new work",
        "Read the requested changes and return the revised posts for approval. Do not reuse a previous approval.",
      ];
    case "approved":
      if (!x.schedule)
        return [
          "Recheck approvals after correcting the time zone",
          "Local times cannot be verified yet. You can still check destinations and copy.",
          approvalChecks(c, now, false),
        ];
      return x.unready
        ? [
            "Fix approval blockers",
            "Check dates, connected destinations and copy restrictions. One post can have several issues. Edits require another approval.",
            approvalChecks(c, now, true),
          ]
        : [
            "Review the approved schedule",
            "Check the final copy, local time and destinations. Approval alone does not schedule a post.",
          ];
    case "drafts":
      return [
        "Review drafts before planning more",
        "Check whether saved drafts fit the calendar before creating new material. Verify copy and destinations before requesting approval.",
      ];
    case "review":
      return [
        "Check pending reviews",
        x.approvals.unknown
          ? "Some request times are unknown. Check the review record before deciding whether to follow up."
          : "No dated review has reached the 48-hour follow-up threshold. Check the review status before sending a reminder.",
      ];
    case "empty":
    case "ending": {
      const later =
        x.schedule.next && key === "empty"
          ? "Next scheduled date: " + x.schedule.next
          : null;
      return [
        key === "empty"
          ? "Check the gap in coverage"
          : "Plan beyond the last scheduled date",
        n.Approved
          ? "Check whether approved work covers the gap before creating more posts."
          : n.Draft
            ? "Check saved drafts against the plan before filling open dates."
            : "Confirm any planned breaks with the client before filling open dates.",
        later ||
          (key === "ending"
            ? quantity(x.schedule.coverage[horizon].days, "scheduled day") +
              " in this window"
            : null),
      ];
    }
  }
}

function historyNote(snapshot) {
  const { month, prior, report: r } = snapshot;
  const label = monthName(month);
  if (!r.complete || r.undatedPublished)
    return {
      label,
      available: false,
      detail: !r.complete
        ? r.reason + ". No month-to-month comparison."
        : quantity(r.undatedPublished, "Published record") +
          " with no usable date. Check dates before comparing months.",
    };
  return {
    label,
    available: true,
    published: r.published,
    previous: r.previous,
    prior: monthName(prior),
    days: r.days,
    detail:
      r.delta < 0
        ? "Fewer posts are marked Published. Compare planned breaks and campaign dates before changing frequency."
        : !r.published
          ? "No dated posts are marked Published. Verify the plan and provider records before filling the calendar."
          : r.days * 2 < r.published
            ? "Several posts share dates. Check whether that clustering was intentional."
            : "Check the planned calendar against the days with published activity.",
  };
}

// One explicit, read-only request. Never serialize raw client data, or expose
// recommendations to report exports, public previews or scoped workspaces.
export function clientBrief(db, id, windowDays, now = new Date()) {
  const horizon = horizons.find((n) => String(n) === windowDays);
  if (!horizon) reject("Choose a 7, 14 or 30 day window.", 400);
  const clients = db.clients.filter((c) => c.id === id);
  if (
    !id ||
    typeof id !== "string" ||
    clients.length !== 1 ||
    clients[0].demo ||
    clients[0].agencyOnly
  )
    reject("Client brief unavailable.", 404);
  const [c] = clients;
  const clock = localNow(c, now);
  const month = (clock.isValid ? clock : localNow({ zone: "UTC" }, now))
    .minus({ months: 1 })
    .toFormat("yyyy-MM");
  const base = { id, name: workspaceTitle(c.name), horizon };
  let snapshot;
  try {
    snapshot = analyticsSnapshot(db, month, id, now);
  } catch (e) {
    if (e.status !== 409) throw e;
    return {
      ...base,
      blocked: true,
      reason:
        c.matchState === "pending"
          ? "Verification pending. Check outstanding invitations and sync accounts and posts in the connected app."
          : c.reportingHold
            ? "Sync posting data to verify this renamed workspace."
            : "Confirm profile ownership in the connected app before using client data.",
    };
  }
  return {
    ...base,
    label: snapshot.report.label,
    ...workPlan(c, horizon, now),
    history: historyNote(snapshot),
  };
}

function workPlan(c, horizon, now) {
  const [x] = clientSummary([c], now);
  const rows = dashboardRows([x], horizon);
  const keys = [...rows[0].needs];
  // Existing material should get a look before another planning batch.
  if (
    x.counts.Draft &&
    !x.unready &&
    !x.counts.Approved &&
    !x.counts["Changes requested"]
  ) {
    const gap = keys.findIndex((k) => k === "empty" || k === "ending");
    if (gap >= 0) keys.splice(gap, 0, "drafts");
    else if (!keys.length) keys.push("drafts");
  }
  if (!keys.length && x.approvals.count) keys.push("review");
  const items = keys.slice(0, 3).map((key) => {
    const [task] = workQueue(rows, key);
    const [title, detail, context] = guidance(key, c, x, horizon, now);
    return {
      title,
      detail,
      evidence: [
        key === "approved" && !x.schedule
          ? x.counts.Approved + " approved"
          : key === "empty"
            ? "No scheduled posts in " + horizon + " days"
            : task.reason,
        context,
      ]
        .filter(Boolean)
        .join(" · "),
      cta: task.action.cta,
      intent: queueIntent(task, 0, { horizon, day: null }, false),
    };
  });
  return {
    zone: x.schedule ? c.zone : null,
    start: x.schedule?.start || null,
    items,
    coverage:
      x.schedule && !scheduleChecks(x) ? x.schedule.coverage[horizon] : null,
  };
}

// An independent roster poll may have seen a newer hold while the action
// was in flight. Read once more after that refresh; never auto-retry writes,
// authorization failures or cancelled navigation.
export async function readBriefAction(read, revision, active) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const start = revision();
    const result = await read();
    if (!active()) return null;
    if (start === revision()) return result;
  }
  throw Error(
    "The dashboard refreshed during this check. Refresh the brief and try again.",
  );
}

// A queue destination alone is insufficient: an open draft may still exist
// after higher-priority work replaces it. Verify the displayed recommendation
// against the exact workspace returned with the latest brief, including
// time-dependent changes during transit.
export function briefIntent(
  previous,
  { brief, client },
  index,
  now = new Date(),
) {
  if (
    !brief ||
    brief.blocked ||
    !client ||
    client.demo ||
    client.agencyOnly ||
    client.reportingHold ||
    (client.matchState && client.matchState !== "confirmed") ||
    client.id !== brief.id ||
    workspaceTitle(client.name) !== brief.name ||
    !Number.isInteger(index) ||
    !brief.items?.[index] ||
    JSON.stringify(previous) !== JSON.stringify(brief)
  )
    return null;
  const plan = workPlan(client, brief.horizon, now);
  if (
    Object.keys(plan).some(
      (k) => JSON.stringify(plan[k]) !== JSON.stringify(brief[k]),
    )
  )
    return null;
  return plan.items[index].intent;
}
