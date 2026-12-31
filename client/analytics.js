import { issueInfo } from "./report-exceptions.js";
import { workspaceNameKey } from "./workspace-name.js";
import { DateTime } from "luxon";
import { calendarPosts, localNow } from "./planning.js";
import { defaultKit, validColor, typefaces } from "./creative.js";

export function validMonth(value) {
  return (
    typeof value === "string" &&
    /^(?:19|20|21)\d\d-(?:0[1-9]|1[0-2])$/.test(value)
  );
}
export function reportPeriod(month) {
  if (!validMonth(month))
    throw Object.assign(Error("Choose a valid report month."), { status: 400 });
  const current = DateTime.fromISO(month + "-01", { zone: "utc" });
  const prior = current.minus({ months: 1 });
  return {
    month,
    prior: prior.toFormat("yyyy-MM"),
    days: current.daysInMonth,
    priorDays: prior.daysInMonth,
  };
}
export function monthName(month) {
  return DateTime.fromISO(month + "-01", {
    zone: "utc",
    locale: "en-US",
  }).toFormat("LLLL yyyy");
}

const states = [
  "Published",
  "Failed",
  "Partial",
  "Scheduled",
  "Publishing",
  "Cancelled",
  "Draft",
  "In review",
  "Changes requested",
  "Approved",
  "Other",
];
const networkNames = {
  instagram: "Instagram",
  facebook: "Facebook",
  googlebusiness: "Google Business",
  linkedin: "LinkedIn",
  twitter: "X",
  x: "X",
  pinterest: "Pinterest",
  tiktok: "TikTok",
  youtube: "YouTube",
  threads: "Threads",
  bluesky: "Bluesky",
  snapchat: "Snapchat",
};
function destinations(p, platforms) {
  const labels = (p.accounts || []).map((id, i) => {
    const key = String(
      platforms.get(id) || p.historicalChannels?.[i] || "",
    ).toLowerCase();
    return Object.hasOwn(networkNames, key) ? networkNames[key] : "Other";
  });
  return new Set(labels.length ? labels : ["Unspecified"]);
}

// Use the saved local date. A repeated clock hour during a DST change still
// has one calendar day. Don't convert it again using the operator's offset.
export function reportDay(when, period) {
  if (
    typeof when !== "string" ||
    !/^\d{4}-(?:0[1-9]|1[0-2])-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(when)
  )
    return 0;
  const day = Number(when.slice(8, 10)),
    key = when.slice(0, 7);
  const last =
    key === period?.month
      ? period.days
      : key === period?.prior
        ? period.priorDays
        : new Date(Date.UTC(+key.slice(0, 4), +key.slice(5), 0)).getUTCDate();
  return day <= last ? day : 0;
}

export function savedTimestamp(value, zone) {
  return typeof value === "string" &&
    // Luxon fills in today's date for a bare time. That is not proof of an import.
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(
      value,
    )
    ? DateTime.fromISO(value, { zone: zone || "invalid" })
    : null;
}

function activity(c, period, now, detail, postsSyncedAt, label) {
  const { month, prior, days } = period;
  const clock = localNow(c, now);
  const fetched = savedTimestamp(postsSyncedAt, c.zone);
  const code = !clock.isValid
    ? "zone"
    : !c.profiles?.length
      ? "profile"
      : month >= clock.toFormat("yyyy-MM")
        ? "open"
        : !fetched?.isValid || fetched > clock
          ? "unknown"
          : month >= fetched.toFormat("yyyy-MM")
            ? "stale"
            : null;
  const reason = code ? issueInfo(code).reason : null;
  const complete = !code;
  const counts = Object.fromEntries(states.map((key) => [key, 0]));
  const daily = Array(days).fill(0);
  const networks = new Map();
  const platforms = new Map(c.accounts.map((a) => [a.id, a.platform]));
  const affected = [];
  let previous = 0,
    total = 0,
    undated = 0,
    undatedPublished = 0;
  for (const p of calendarPosts(c)) {
    const day = reportDay(p.when, period);
    if (!day) {
      undated++;
      if (p.status === "Published") {
        undatedPublished++;
        if (detail)
          affected.push(
            JSON.stringify([p.id, p.version, p.revision, p.when, p.accounts]),
          );
      }
      continue;
    }
    const key = p.when.slice(0, 7);
    if (key === prior && p.status === "Published") previous++;
    if (key !== month) continue;
    total++;
    counts[states.includes(p.status) ? p.status : "Other"]++;
    if (p.status !== "Published") continue;
    daily[day - 1]++;
    if (detail)
      for (const label of destinations(p, platforms))
        networks.set(label, (networks.get(label) || 0) + 1);
  }
  const published = counts.Published;
  const issues = counts.Failed + counts.Partial;
  const delta = complete ? published - previous : null;
  const row = {
    id: c.id,
    name: c.name,
    label,
    reason,
    zone: clock.isValid ? c.zone : null,
    total,
    published,
    issues,
    previous,
    delta,
    days: daily.filter(Boolean).length,
    complete,
    undated,
  };
  if (!detail) return { row, code };
  const kit = c.creativeKit || defaultKit;
  return {
    code,
    affected,
    row: {
      ...row,
      undatedPublished,
      counts,
      daily,
      networks: [...networks].sort(
        (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
      ),
      brand: {
        primary: validColor(kit.primary) ? kit.primary : defaultKit.primary,
        accent: validColor(kit.accent) ? kit.accent : defaultKit.accent,
        font: Object.hasOwn(typefaces, kit.font) ? kit.font : defaultKit.font,
      },
    },
  };
}

// Same projection for the authenticated server and private offline snapshots.
// An invalid client parameter must never fall back to a portfolio response.
export function analyticsSnapshot(
  { clients, postsSyncedAt },
  month,
  client,
  now = new Date(),
  review = null,
  includeIds = null,
) {
  // In the recurring view each row chooses its own last closed month.
  // A detail always pins a concrete month, even across local midnight.
  const latest = review && month === "latest" && client === undefined;
  const period = latest ? null : reportPeriod(month);
  const available = clients.filter((c) => !c.demo && !c.agencyOnly);
  const shared = {
    month,
    prior: period?.prior ?? null,
    postsSyncedAt: postsSyncedAt || null,
  };
  // Disambiguate same-name workspaces in a snapshot without printing account IDs.
  const identities = new Map();
  for (const c of clients)
    identities.set(c.id, (identities.get(c.id) || 0) + 1);
  const groups = new Map();
  const groupKey = (c) => workspaceNameKey(c.name);
  for (const c of available) {
    const key = groupKey(c);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c.id);
  }
  for (const ids of groups.values()) ids.sort();
  const summarize = (c, detail) => {
    const clock = latest ? localNow(c, now) : null;
    const selected = latest
      ? clock.isValid
        ? reportPeriod(clock.minus({ months: 1 }).toFormat("yyyy-MM"))
        : null
      : period;
    const ids = groups.get(groupKey(c));
    const displayName = c.name || "Unnamed workspace";
    const label =
      ids.length === 1
        ? displayName
        : displayName + " · Workspace " + (ids.indexOf(c.id) + 1);
    // Provider matching is by normalized name. With conflicting workspaces
    // or pooled profiles we can't safely attribute posts to one client.
    const ambiguous =
      !c.id || typeof c.id !== "string" || identities.get(c.id) !== 1;
    const ownership =
      !groupKey(c) ||
      (c.matchState !== "confirmed" &&
        (!!c.matchState || ids.length > 1 || c.profiles?.length > 1));
    if (ambiguous || ownership || c.reportingHold || !selected) {
      const code = ambiguous
        ? "identity"
        : c.matchState === "pending"
          ? "pending"
          : c.matchState === "unassigned"
            ? "unassigned"
            : ownership
              ? "match"
              : c.reportingHold
                ? "rename"
                : "zone";
      const reason = issueInfo(code).reason;
      if (detail)
        throw Object.assign(Error(reason + " before exporting a report."), {
          status: 409,
        });
      const row = {
        id: c.id,
        name: c.name,
        label,
        reason,
        blocked: true,
        matchState:
          !ambiguous && c.matchState !== "confirmed" ? c.matchState : undefined,
        complete: false,
        published: null,
        issues: null,
        delta: null,
        days: null,
      };
      if (review)
        row.review = review(
          c,
          { ...shared, month: selected?.month || null, report: row },
          false,
          code,
        );
      return row;
    }
    const {
      row: report,
      code,
      affected,
    } = activity(c, selected, now, detail || !!review, postsSyncedAt, label);
    if (!review) return report;
    if (report.undatedPublished) {
      report.complete = false;
      report.delta = null;
      report.reason = report.reason || issueInfo("dates").reason;
    }
    const snapshot = {
      ...shared,
      month: selected.month,
      prior: selected.prior,
      report,
    };
    const status = review(
      c,
      snapshot,
      detail,
      code || (report.undatedPublished ? "dates" : null),
      affected,
    );
    if (detail) return { ...snapshot, review: status };
    const { daily, counts, networks, brand, undatedPublished, ...summary } =
      report;
    return { ...summary, review: status };
  };
  if (client !== undefined) {
    const c =
      typeof client === "string" &&
      client &&
      available.find((x) => x.id === client);
    if (!c || identities.get(client) !== 1)
      throw Object.assign(Error("Report not available for this client."), {
        status: 404,
      });
    const result = summarize(c, true);
    return review ? result : { ...shared, report: result };
  }
  return {
    ...shared,
    // Filter only after calculating ID and name collisions across the roster.
    rows: available
      .filter((c) => !includeIds || includeIds.has(c.id))
      .map((c) => summarize(c, false)),
  };
}

export function portfolio(rows) {
  return {
    published: rows.reduce((sum, r) => sum + r.published, 0),
    blocked: rows.filter((r) => r.blocked).length,
    active: rows.filter((r) => r.published > 0).length,
    issues: rows.filter((r) => r.issues > 0).length,
    missing: rows.filter((r) => r.complete && !r.published).length,
    unconfirmed: rows.filter((r) => !r.complete).length,
    lower: rows.filter((r) => r.delta < 0).length,
    complete: rows.every((r) => r.complete),
  };
}
export function reportRows(
  rows,
  { query = "", filter = "all", sort = "priority" },
) {
  const term = query.toLowerCase().trim();
  const rank = (r) =>
    r.issues
      ? 0
      : r.complete && !r.published
        ? 1
        : r.delta < 0
          ? 2
          : !r.complete
            ? 3
            : 4;
  const compare = (a, b) => {
    if (sort === "published") return b.published - a.published;
    if (sort === "change") return (a.delta ?? Infinity) - (b.delta ?? Infinity);
    if (sort === "name") return 0;
    return (
      rank(a) - rank(b) ||
      b.issues - a.issues ||
      (a.delta ?? 0) - (b.delta ?? 0)
    );
  };
  return rows
    .filter(
      (r) =>
        (r.label || r.name || "").toLowerCase().includes(term) &&
        (filter === "all" ||
          (r.review && r.review.state === filter) ||
          (filter === "issues" && r.issues) ||
          (filter === "lower" && r.delta < 0) ||
          (filter === "unconfirmed" && !r.complete) ||
          (filter === "missing" && r.complete && !r.published)),
    )
    .sort(
      (a, b) =>
        compare(a, b) ||
        (a.name || "").localeCompare(b.name || "") ||
        String(a.id).localeCompare(String(b.id)),
    );
}
