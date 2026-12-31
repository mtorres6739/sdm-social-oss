import { createHash } from "node:crypto";
import { held, matchReview } from "./profile-matches.js";
import { calendarPosts } from "./client/planning.js";
import { clientSummary, scheduleChecks } from "./client/summary.js";
import { savedTimestamp, reportDay } from "./client/analytics.js";
import { heldCalendar, savedMedia } from "./calendar-agent.js";

const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ordered = (values) => [...values].sort();
export const healthRef = (id) => digest(["SDM health workspace", id]);
const assignment = (set) =>
  digest([
    set.roster,
    set.confirmedAt,
    ordered(set.members),
    ordered(set.pairs.map((p) => JSON.stringify([p.profile, p.workspace]))),
  ]);
const real = (c) => !c.demo && !c.agencyOnly;
const label = (name) => (typeof name === "string" ? name.trim() : "");
const identityProblem = (db) =>
  duplicates(db.clients.map((c) => c.id)).size > 0 ||
  db.clients.some(
    (c) => real(c) && (/[/\\?#%]/.test(c.id) || [".", ".."].includes(c.id)),
  );

// Stable across sorting and filtering. Reserve literal names before adding
// disambiguators, including a literal "Studio · Workspace 1".
function labels(items, kind) {
  const base = new Map(
    items.map((item) => [
      item.id,
      label(item.name) || "Unnamed " + kind.toLowerCase(),
    ]),
  );
  const normalize = (name) =>
    name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
  const names = [...base.values()].map(normalize),
    used = new Set(names),
    shared = duplicates(names);
  const counts = new Map();
  for (const id of ordered(base.keys())) {
    const name = base.get(id),
      key = normalize(name);
    if (!shared.has(key)) continue;
    let n = counts.get(key) || 0,
      next;
    do {
      next = name + " · " + kind + " " + ++n;
    } while (used.has(normalize(next)));
    counts.set(key, n);
    used.add(normalize(next));
    base.set(id, next);
  }
  return base;
}
function providerIDs(db) {
  return new Set(
    [
      ...db.clients.flatMap((c) => [
        ...c.profiles,
        ...c.accounts.map((a) => a.id),
        c.id,
        ...(typeof c.workspace === "string" ? [c.workspace] : []),
      ]),
      ...(db.profileLabels || []).map((p) => p.id),
      ...(db.profileHistory || []).map(([k]) => k.slice(k.indexOf(":") + 1)),
    ].map(label),
  );
}
export function workspaceLabels(db) {
  if (identityProblem(db))
    throw Object.assign(
      Error(
        "Workspace identities conflict. Check the client directory before continuing.",
      ),
      { status: 409 },
    );
  const sensitive = providerIDs(db);
  return labels(
    db.clients.filter(real).map((c) => ({
      id: c.id,
      name: sensitive.has(label(c.name)) ? "" : c.name,
    })),
    "Workspace",
  );
}

// One operator decision per saved group. The public list contains no provider
// IDs, post contents, account handles or connections. Seal even the details
// that are not displayed: equal counts are not interchangeable evidence.
export function pendingImpact(db) {
  const groups = [],
    evidence = [];
  const names = workspaceLabels(db),
    sensitive = providerIDs(db);
  for (const set of db.matchSets || []) {
    if (set.state !== "pending") continue;
    const first = ordered(set.members)[0];
    const review = matchReview(db, first);
    if (
      review.state !== "pending" ||
      review.problem ||
      JSON.stringify(ordered(set.members)) !==
        JSON.stringify(ordered(review.workspaces.map((w) => w.id)))
    )
      throw Object.assign(
        Error("Saved assignments changed. Review the matches again."),
        { status: 409 },
      );
    const target = new Map(review.pairs.map((p) => [p.profile, p.workspace]));
    const profileNames = labels(
      review.profiles.map((p) => ({
        id: p.id,
        name:
          label(p.name) && !sensitive.has(label(p.name))
            ? p.name
            : "Posting profile",
      })),
      "Profile",
    );
    const workspaces = review.workspaces.map((w) => {
      const profiles = review.profiles.filter((p) => target.get(p.id) === w.id);
      const ids = new Set(profiles.flatMap((p) => p.accounts.map((a) => a.id)));
      return {
        id: healthRef(w.id),
        name: names.get(w.id),
        profiles: profiles.map((p) => ({
          label: profileNames.get(p.id),
          accounts: p.accounts.length,
        })),
        resets: w.accountsInUse.filter((list) =>
          list.some((id) => !ids.has(id)),
        ).length,
        transfers: profiles.filter((p) => (p.previousOwner || p.owner) !== w.id)
          .length,
      };
    });
    const key = assignment(set);
    groups.push({ key, workspaces, invitations: review.outstanding.length });
    evidence.push([key, review.revision]);
  }
  return { groups, binding: digest([groups, evidence]) };
}

function duplicates(values) {
  const seen = new Set(),
    repeated = new Set();
  for (const id of values) {
    if (typeof id !== "string" || !id.trim() || seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  return repeated;
}

// Compare only successive posting imports under the same saved routing.
// Never copy the old posts into a calendar, or infer deletion or publication.
function routing(c) {
  if (
    !real(c) ||
    held(c) ||
    c.reportingHold ||
    c.matchMissing ||
    !c.profiles.length ||
    !c.accounts.length ||
    c.accounts.some(
      (a) => !a.id || !a.profileId || !c.profiles.includes(a.profileId),
    )
  )
    return null;
  return digest([
    c.id,
    c.workspace,
    c.matchState,
    ordered(c.profiles),
    ordered(
      c.accounts.map((a) => JSON.stringify([a.id, a.profileId, a.platform])),
    ),
  ]);
}
export function postAbsences(before, after, imported) {
  if (identityProblem(before) || identityProblem(after)) return [];
  const prior = savedTimestamp(before.postsSyncedAt, "UTC");
  const current = savedTimestamp(after.postsSyncedAt, "UTC");
  if (!prior?.isValid || !current?.isValid || prior >= current) return [];
  const known = new Set(imported.map((p) => p.id));
  const latest = new Map(after.clients.map((c) => [c.id, c]));
  const duplicate = duplicates(
    before.clients.flatMap((c) =>
      c.posts.filter((p) => p.remote).map((p) => p.id),
    ),
  );
  return before.clients.flatMap((c) => {
    const key = routing(c);
    const next = latest.get(c.id);
    if (!key || !next || key !== routing(next)) return [];
    const count = calendarPosts(c).filter(
      (p) =>
        p.remote &&
        !p.archivedReview &&
        typeof p.id === "string" &&
        p.id.trim() &&
        !duplicate.has(p.id) &&
        !known.has(p.id),
    ).length;
    return count ? [{ id: c.id, key, count, at: after.postsSyncedAt }] : [];
  });
}

// This is a saved-data inspection, never a claim about the live provider.
// A held client has a source preview, not a trustworthy posting forecast.
export function accountHealth(db, now = new Date()) {
  return savedOverview(db, now, false);
}

// Reuse the summary used to classify health. No second clock or client
// lookup can change the schedule between a count and its queue action.
export function commandCenter(db, now = new Date(), target = null) {
  return savedOverview(db, now, true, target);
}

const networks = new Set([
  "instagram",
  "facebook",
  "googlebusiness",
  "linkedin",
  "twitter",
  "pinterest",
  "tiktok",
  "youtube",
  "threads",
  "bluesky",
  "snapchat",
]);
const knownStatuses = new Set([
  "Scheduled",
  "In review",
  "Changes requested",
  "Draft",
  "Approved",
  "Failed",
  "Partial",
  "Published",
]);
function queueFields(x) {
  return {
    schedule: x.schedule,
    approvals: x.approvals,
    unready: x.unready,
    reconnect: x.reconnect,
    channels: [
      ...new Set(x.channels.map((k) => (networks.has(k) ? k : "other"))),
    ],
    counts: Object.fromEntries(
      Object.entries(x.counts).filter(([k]) => knownStatuses.has(k)),
    ),
  };
}
function savedOverview(db, now, command, target) {
  const names = workspaceLabels(db);
  const clients = db.clients.filter(real);
  const accountConflicts = duplicates(
    clients.flatMap((c) => c.accounts.map((a) => a.id)),
  );
  const profileConflicts = duplicates(clients.flatMap((c) => c.profiles));
  const selected = target ? clients.filter((c) => c === target) : clients;
  const summary = new Map(
    clientSummary(
      selected.filter((c) => !held(c)),
      now,
    ).map((x) => [x.id, x]),
  );
  const sets = new Map(),
    review = [],
    pending = [];
  for (const set of db.matchSets || []) {
    const ids = ordered(set.members);
    const key = assignment(set);
    for (const id of ids) sets.set(id, { set, key });
    if (set.state === "review") review.push(ids.map(healthRef));
    if (set.state === "pending") pending.push(ids.map(healthRef));
  }
  const stamp = savedTimestamp(db.postsSyncedAt, "UTC");
  const postsSyncedAt =
    stamp?.isValid && stamp.toMillis() <= now.getTime() ? stamp.toISO() : null;
  const classify = savedMedia(db);
  const rows = selected.map((c) => {
    const { set, key } = sets.get(c.id) || {};
    const base = {
      id: healthRef(c.id),
      name: names.get(c.id),
      match: c.matchState || null,
      assignment: key,
    };
    if (held(c)) {
      const preview = heldCalendar(db, c, true);
      const issue =
        c.matchState === "pending"
          ? set?.outstanding?.length
            ? "invitation"
            : "pending"
          : c.matchState === "unassigned"
            ? "unassigned"
            : "review";
      return {
        ...base,
        category: "matches",
        issues: [issue],
        visible: preview.posts.length,
        omitted: preview.calendarCheck?.omitted ?? c.posts.length,
        excluded: preview.posts.reduce((n, p) => n + p.unavailable, 0),
        unverifiedLinks: preview.posts.reduce(
          (n, p) => n + p.unverifiedLinks,
          0,
        ),
      };
    }
    const x = summary.get(c.id);
    const posts = calendarPosts(c);
    const issues = [];
    const ambiguous =
      c.profiles.some((p) => profileConflicts.has(p)) ||
      c.accounts.some(
        (a) => accountConflicts.has(a.id) || !c.profiles.includes(a.profileId),
      );
    const connected = c.accounts.filter((a) => a.status === "connected").length;
    const aligned =
      set?.state === "confirmed" &&
      c.matchState === "confirmed" &&
      c.profiles.length > 0 &&
      set.pairs.filter((p) => p.workspace === c.id).length ===
        c.profiles.length &&
      c.profiles.every((id) =>
        set.pairs.some((p) => p.profile === id && p.workspace === c.id),
      );
    if (c.reportingHold || c.matchMissing || !label(c.name))
      issues.push("directory");
    if (ambiguous) issues.push("ownership");
    else if (!c.accounts.length) issues.push("none");
    else if (x.reconnect) issues.push("reconnect");
    else if (connected !== c.accounts.length) issues.push("status");
    const connection = issues.length > 0;
    const undated = posts.filter(
      (p) => p.status !== "Draft" && !reportDay(p.when),
    ).length;
    const omitted = c.posts.length - posts.length;
    const absent =
      (postsSyncedAt &&
        !ambiguous &&
        db.postAbsences?.find(
          (item) =>
            item.at === db.postsSyncedAt &&
            item.id === c.id &&
            item.key === routing(c),
        )?.count) ||
      0;
    if (absent) issues.push("absent");
    const mediaIssues = posts.filter(
      (p) =>
        Array.isArray(p.media) &&
        p.media.some((src) => classify(c, src) === "unverified"),
    ).length;
    if (mediaIssues) issues.push("media");
    if (!posts.length) issues.push(omitted ? "hidden" : "empty");
    else if (omitted) issues.push("omitted");
    if (!x.schedule || x.schedule.unverified) issues.push("dates");
    if (undated) issues.push("undated");
    if (x.counts.Failed || x.counts.Partial) issues.push("failed");
    if (x.unready) issues.push("unready");
    const calendar = issues.length > 0;
    const upcoming =
      x.schedule && !scheduleChecks(x) ? x.schedule.coverage[14].posts : null;
    if (upcoming === 0 && posts.length) issues.push("gap");
    return {
      ...base,
      ...(command
        ? { summary: queueFields(ambiguous ? { ...x, channels: [] } : x) }
        : {}),
      category: connection
        ? "connections"
        : calendar
          ? "calendar"
          : upcoming === 0
            ? "schedule"
            : "clear",
      issues,
      visible: posts.length,
      omitted,
      undated,
      upcoming,
      absent,
      mediaIssues,
      attached: posts.filter((p) => Array.isArray(p.media) && p.media.length)
        .length,
      connected: ambiguous ? null : connected,
      total: ambiguous ? null : c.accounts.length,
      ...(aligned &&
      !ambiguous &&
      !c.reportingHold &&
      !c.matchMissing &&
      label(c.name)
        ? { verified: key }
        : {}),
    };
  });
  return { checkedAt: now.toISOString(), postsSyncedAt, rows, review, pending };
}
