import {
  calendarPosts,
  forAgencyOnly,
  localNow,
  localSlot,
  readiness,
} from "./planning.js";
import { captionIssue } from "./brand.js";
import { reviewAges } from "./approvals.js";
export { forAgencyOnly } from "./planning.js";
export const horizons = [7, 14, 30];
// Display only. Never write a fallback name into the ownership graph.
export const workspaceTitle = (value) =>
  typeof value === "string" && value.trim() ? value : "Unnamed workspace";
function coverageFor(c, posts, now) {
  const clock = localNow(c, now);
  if (!clock.isValid) return null;
  const scheduled = posts.filter((p) => p.status === "Scheduled");
  const upcoming = scheduled
    .map((p) => localSlot(p.when, clock.zoneName))
    .filter((slot) => slot && slot > clock)
    .sort((a, b) => a - b);
  const coverage = {};
  for (const days of horizons) {
    const end = clock.startOf("day").plus({ days });
    const slots = upcoming.filter((d) => d < end);
    coverage[days] = {
      posts: slots.length,
      days: new Set(slots.map((d) => d.toISODate())).size,
    };
  }
  // Bucket by local calendar date, not elapsed 24-hour intervals across DST.
  const start = clock.toISODate();
  const daily = Array(horizons.at(-1)).fill(0);
  for (const slot of upcoming) {
    const day = (Date.parse(slot.toISODate()) - Date.parse(start)) / 86400000;
    if (day >= daily.length) break;
    if (day >= 0) daily[day]++;
  }
  return {
    coverage,
    start,
    daily,
    next: upcoming[0]?.toISODate() || null,
    last: upcoming.at(-1)?.toISODate() || null,
    unverified: scheduled.length - upcoming.length,
  };
}

// An active schedule with its last post inside this window is different from a gap.
export function scheduleChecks(x) {
  return (x.schedule?.unverified || 0) + (x.schedule?.excluded || 0);
}
export function endsWithin(x, horizon) {
  const scheduled = x.schedule?.coverage[horizon]?.posts;
  return !!scheduled && !scheduleChecks(x) && scheduled === x.counts.Scheduled;
}

export function approvedGap(c, p, now, validZone) {
  if (p.status !== "Approved" || p.agencyOnly) return "";
  if (captionIssue(c, p.caption)) return "Contains a blocked phrase";
  const { needsTime: time, needsChannel } = readiness(c, p, now);
  // Summary ranking counts independent blockers, not one broken clock per
  // approval. The publishing gate still requires a valid future local slot.
  if (time && validZone === undefined && !localNow(c).isValid)
    return needsChannel
      ? "Check the client time zone and connected account"
      : "Check the client time zone";
  const needsTime = time && validZone !== false;
  if (needsTime && needsChannel)
    return "Needs a future time and connected account";
  if (needsTime) return "Needs a valid future time";
  return needsChannel ? "Needs a connected account" : "";
}

export function canPlanMonth(meta, c) {
  return (
    !!c &&
    !c.agencyOnly &&
    (!c.matchState || c.matchState === "confirmed") &&
    !!(c.demo || (meta?.agency && !meta.readOnly))
  );
}
export function nextAction(x, horizon, meta = { agency: true }) {
  if (x.matchState && x.matchState !== "confirmed")
    return ["View hold", "Calendar"];
  const n = x.counts;
  if (n.Failed) return ["Check failures", "All posts", "Failed"];
  if (n.Partial) return ["Check partials", "All posts", "Partial"];
  if (x.reconnect) return ["Reconnect", "Social accounts"];
  if (!x.schedule) return ["Check timezone", "Settings"];
  if (scheduleChecks(x)) return ["Check schedule", "All posts", "Scheduled"];
  if (x.unready) return ["Check approved", "Approvals", "Approved"];
  if (n["Changes requested"])
    return ["See revisions", "Approvals", "Changes requested"];
  if (n.Approved) return ["See approved", "Approvals", "Approved"];
  if (n["In review"]) return ["Review posts", "Approvals", "In review"];
  if (!x.channels.length) return ["Connect accounts", "Social accounts"];
  if (n.Draft) return ["Open drafts", "All posts", "Draft"];
  if (!x.services) return ["Add services", "Brand profile"];
  if (
    canPlanMonth(meta, x) &&
    (!x.schedule.coverage[horizon].posts || endsWithin(x, horizon))
  )
    return ["Plan month", "Calendar", "", "month"];
  return ["Open calendar", "Calendar"];
}
export function priority(x, horizon) {
  if (
    (x.matchState && x.matchState !== "confirmed") ||
    x.counts.Failed ||
    x.counts.Partial
  )
    return 0;
  if (x.reconnect || !x.schedule || scheduleChecks(x) || x.unready) return 1;
  if (!x.schedule.coverage[horizon].posts) return 2;
  if (
    x.counts["Changes requested"] ||
    x.counts.Approved ||
    x.counts["In review"]
  )
    return 3;
  return endsWithin(x, horizon) ? 4 : 5;
}
export function clientSummary(clients, now = new Date()) {
  return clients
    .filter((c) => !c.demo && !c.agencyOnly)
    .map((c) => {
      const counts = {};
      const posts = calendarPosts(c);
      const schedule = coverageFor(c, posts, now);
      // An excluded schedule is not evidence of an empty calendar. Count
      // the uncertainty without adding its dates, destinations or coverage.
      if (schedule && (!c.matchState || c.matchState === "confirmed")) {
        const excluded = c.posts.filter(
          (p) => p.status === "Scheduled" && forAgencyOnly(c, p),
        ).length;
        if (excluded) schedule.excluded = excluded;
      }
      for (const post of posts)
        counts[post.status] = (counts[post.status] || 0) + 1;
      return {
        id: c.id,
        schedule,
        approvals: reviewAges(posts, now.getTime()),
        unready: posts.filter((p) =>
          approvedGap(c, p, now.getTime(), !!schedule),
        ).length,
        hasMedia: !!c.library?.length || posts.some((p) => p.media?.length),
        name: workspaceTitle(c.name),
        ...(c.matchState ? { matchState: c.matchState } : {}),
        workspace: !!c.workspace,
        zernio: !!c.profiles.length,
        services: !!c.services?.trim(),
        channels: [
          ...new Set(
            c.accounts
              .filter((a) => a.status === "connected")
              .map((a) => a.platform),
          ),
        ],
        reconnect: c.accounts.some((a) => a.status === "Reconnect"),
        counts,
      };
    });
}
