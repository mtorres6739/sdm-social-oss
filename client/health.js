export const categories = {
  matches: "Profile holds",
  connections: "Connections",
  calendar: "Calendar checks",
  schedule: "Schedule gaps",
  clear: "No flags",
};
export const issueText = {
  review: "Confirm profile ownership",
  pending: "Saved · ready to verify",
  invitation: "Waiting on a Zernio invitation",
  unassigned: "No profile assigned",
  directory: "Workspace changed · check provider records",
  ownership: "Account ownership unclear",
  none: "No posting accounts saved",
  reconnect: "Reconnect requested",
  status: "Check account status",
  hidden: "Only archived or unresolved records",
  empty: "No posts saved here",
  omitted: "Archived or unresolved posts excluded",
  dates: "Check schedule dates or time zone",
  failed: "Failed or partial posts",
  unready: "Approved posts need attention",
  gap: "No saved schedule in the next 14 days",
};
export const amount = (n, label) => n + " " + label + (n === 1 ? "" : "s");
export function reasons(row) {
  return (
    row.issues
      .map((code) => {
        if (code === "absent")
          return amount(row.absent, "prior post") + " not in latest import";
        if (code === "media")
          return (
            amount(row.mediaIssues, "post") + " with unverified library links"
          );
        if (code === "undated") return amount(row.undated, "undated post");
        return issueText[code];
      })
      .join(" · ") || "Connected with upcoming posts"
  );
}
export function healthRows(rows, filter, query) {
  const needle = query.trim().toLowerCase(),
    order = Object.keys(categories);
  return rows
    .filter(
      (r) =>
        (filter === "all" || r.category === filter) &&
        r.name.toLowerCase().includes(needle),
    )
    .sort(
      (a, b) =>
        order.indexOf(a.category) - order.indexOf(b.category) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}
// Resolve each original workspace, not just the HTTP response or group state.
export function batchResults(groups, rows) {
  const index = new Map();
  for (const row of rows)
    if (typeof row.id === "string" && row.id.trim())
      index.set(row.id, index.has(row.id) ? null : row);
  return groups.flatMap((g) =>
    g.workspaces.map((w) => {
      const current = index.get(w.id);
      let status = "Review again";
      if (g.key && current?.assignment === g.key) {
        if (
          current.match === "confirmed" &&
          current.verified === g.key &&
          w.profiles.length
        )
          status = "Verified";
        else if (current.match === "unassigned") status = "Unassigned";
        else if (current.match === "pending")
          status = current.issues.includes("invitation")
            ? "Open invitation"
            : "Pending";
      }
      return { id: w.id, name: w.name, status };
    }),
  );
}
