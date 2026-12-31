// Report release blockers, not performance warnings. Keep machine keys
// independent of display copy. One primary next step per client.
export const exceptionGroups = {
  ownership: "Ownership",
  clock: "Time zone",
  sync: "Post sync",
  dates: "Published dates",
  wait: "Open month",
};

const issues = {
  identity: {
    group: "ownership",
    reason: "Check workspace ID",
    help: "Ask the agency administrator to repair missing or duplicate workspace IDs. Do not choose a client by name.",
  },
  match: {
    group: "ownership",
    reason: "Check profile matching",
    help: "Verify the workspace and posting profile IDs before assigning an owner. If no match is available, check the source records and sync both providers.",
    action: "match",
  },
  unassigned: {
    group: "ownership",
    reason: "No profile assigned",
    help: "Check whether this workspace should own a posting profile. Do not assign one just to clear the warning.",
    action: "match",
  },
  profile: {
    group: "ownership",
    reason: "No linked posting profile",
    help: "Confirm the posting profile belongs to this workspace at the source. Then sync accounts and posts.",
    action: "settings",
  },
  zone: {
    group: "clock",
    reason: "Unconfirmed time zone",
    help: "Verify the time zone at the source and have the agency administrator check the saved workspace clock. A sync alone may not change it.",
  },
  pending: {
    group: "sync",
    reason: "Saved · Sync posts to apply",
    help: "Check that old provider invitations have expired or been revoked. Then sync accounts and posts to verify the match.",
    action: "settings",
  },
  rename: {
    group: "sync",
    reason: "Sync posts to confirm the renamed client",
    help: "Check the renamed workspace against the posting profile, then sync accounts and posts.",
    action: "settings",
  },
  unknown: {
    group: "sync",
    reason: "Post sync time unconfirmed",
    help: "Check the source clock and run a fresh accounts and posts sync. A directory refresh does not verify post history.",
    action: "settings",
  },
  stale: {
    group: "sync",
    reason: "Snapshot predates month-end",
    help: "Sync accounts and posts after the client’s month closes. One successful sync can update multiple reports.",
    action: "settings",
  },
  dates: {
    group: "dates",
    reason: "Published dates missing",
    help: "Verify the scheduled dates in the original records, then refresh post history. Undated posts cannot be assigned to any month.",
    action: "dates",
  },
  open: {
    group: "wait",
    reason: "Month not closed",
    help: "Wait until this month ends in the client’s time zone, then sync posts. Choose Latest closed to review an earlier period.",
  },
};
export const issueInfo = (code) => issues[code];

// The check is opaque and permits no writes. Never put workspace or
// provider IDs from another client in the portfolio to support navigation.
export function exceptionStatus(c, snapshot, code, period, digest, affected) {
  const { report, month, postsSyncedAt } = snapshot;
  const info = issueInfo(code);
  const count = report.undatedPublished || 0;
  const action =
    info.action === "match" && !["review", "unassigned"].includes(c.matchState)
      ? null
      : info.action;
  const status = { state: "blocked", reason: info.reason, month, code };
  if (count) status.missingDates = count;
  if (digest && action) {
    status.action = action;
    status.check = digest(
      JSON.stringify([
        "exception",
        period,
        month,
        c.id,
        c.name,
        report.label,
        c.zone,
        c.workspace,
        c.matchState,
        !!c.reportingHold,
        [...(c.profiles || [])].sort(),
        postsSyncedAt,
        code,
        action,
        count,
        code === "dates" ? affected.sort() : null,
      ]),
    );
  }
  return status;
}

export function exceptionDestination({ id, review }, result) {
  if (
    !id ||
    !review.check ||
    review.state !== "blocked" ||
    result?.id !== id ||
    result.check !== review.check ||
    result.action !== review.action ||
    result.month !== review.month
  )
    return null;
  if (result.action === "match") return result.client ? null : "matches";
  if (result.action === "settings") return result.client ? null : "Settings";
  const client = result.client;
  if (client?.id !== id || client.demo || client.agencyOnly) return null;
  if (client.matchState && client.matchState !== "confirmed") return null;
  return result.action === "dates" && review.code === "dates"
    ? "All posts"
    : null;
}

export function exceptionQueue(rows, group, priority) {
  const counts = Object.fromEntries(
    Object.keys(exceptionGroups).map((key) => [key, 0]),
  );
  const blocked = rows.filter((row) => row.review.state === "blocked");
  const category = (row) => issueInfo(row.review.code).group;
  for (const row of blocked) counts[category(row)]++;
  const items = group
    ? blocked.filter((row) => category(row) === group)
    : blocked;
  if (priority) {
    const order = Object.keys(issues);
    const rank = (row) => order.indexOf(row.review.code);
    items.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (b.review.missingDates || 0) - (a.review.missingDates || 0) ||
        String(a.label || "").localeCompare(String(b.label || "")) ||
        String(a.id).localeCompare(String(b.id)),
    );
  }
  return { items, counts, total: blocked.length };
}
