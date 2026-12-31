// Synthetic acceptance harness, not an API client. No network, storage,
// approval or report integration. This intentionally accepts a narrow subset
// of the v2 PostMetricRow schema; see docs/ARCHITECTURE.md for activation gates.
import { DateTime } from "luxon";
import { forAgencyOnly } from "../client/planning.js";
import { refreshMatches } from "../profile-matches.js";
import { workspaceNameKey } from "../client/workspace-name.js";

const platforms = new Set(["instagram", "facebook", "linkedin"]);
const keys = [
  "likes",
  "comments",
  "shares",
  "saves",
  "impressions",
  "reach",
  "clicks",
];
const validId = (id) =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const empty = (a) => Array.isArray(a) && a.length === 0;
function requireEvidence(condition) {
  if (!condition) throw new Error("Metrics unavailable for this selection.");
}
function instant(value) {
  requireEvidence(
    typeof value === "string" &&
      /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(
        value,
      ),
  );
  const parsed = DateTime.fromISO(value, { zone: "utc" });
  requireEvidence(parsed.isValid);
  return parsed.toMillis();
}
function only(items, condition) {
  const found = items.filter(condition);
  requireEvidence(found.length === 1);
  return found[0];
}

// An original remote post has exactly one expected publication per account.
// Never accept a provider result based on a client name, caption, or time.
function select(db, { clientId, postIds }) {
  const all = db.clients;
  requireEvidence(validId(clientId));
  const c = only(all, (x) => x.id === clientId);
  requireEvidence(
    !c.demo &&
      !c.agencyOnly &&
      !c.matchMissing &&
      !c.reportingHold &&
      c.matchState === "confirmed" &&
      c.workspace === clientId &&
      c.profiles.length === 1,
  );
  const profile = c.profiles[0],
    name = workspaceNameKey(c.name);
  requireEvidence(validId(profile) && name);
  only(all, (x) => x.profiles?.includes(profile));
  // The experiment accepts only an explicitly confirmed, still current
  // assignment. Reconcile a clone: don't update history while validating it.
  const copy = refreshMatches(structuredClone(db));
  requireEvidence(
    only(copy.clients, (x) => x.id === clientId).matchState === "confirmed",
  );
  // Explicit assignments cannot be inferred by eliminating other owners.
  const matches = (db.matchSets || []).filter(
    (s) =>
      s.members.includes(clientId) ||
      s.pairs.some((p) => p.profile === profile || p.workspace === clientId),
  );
  const set = only(matches, () => true);
  requireEvidence(
    set.state === "confirmed" &&
      set.members.includes(clientId) &&
      empty(set.outstanding) &&
      only(set.pairs, (p) => p.profile === profile).workspace === clientId &&
      only(set.pairs, (p) => p.workspace === clientId).profile === profile,
  );
  const owned = (key) =>
    only(db.profileHistory || [], (entry) => entry[0] === key)[1] === clientId;
  requireEvidence(owned("profile:" + profile));
  requireEvidence(
    Array.isArray(postIds) &&
      postIds.length > 0 &&
      postIds.length <= 100 &&
      new Set(postIds).size === postIds.length,
  );
  const targets = new Map();
  for (const id of postIds) {
    requireEvidence(validId(id));
    const post = only(c.posts, (p) => p.id === id);
    requireEvidence(
      post.remote === true &&
        post.status === "Published" &&
        !forAgencyOnly(c, post) &&
        !all.some(
          (x) => x !== c && x.posts?.some((p) => p.remote && p.id === id),
        ),
    );
    requireEvidence(post.accounts.length === post.historicalChannels?.length);
    for (const [i, accountId] of post.accounts.entries()) {
      const account = only(c.accounts, (a) => a.id === accountId);
      const key = JSON.stringify([id, accountId]);
      requireEvidence(
        validId(accountId) &&
          !targets.has(key) &&
          account.profileId === profile &&
          owned("account:" + accountId) &&
          platforms.has(account.platform) &&
          post.historicalChannels[i] === account.platform &&
          !all.some(
            (x) => x !== c && x.accounts?.some((a) => a.id === accountId),
          ),
      );
      targets.set(key, account.platform);
    }
  }
  return { profile, targets };
}

function fields(object, allowed) {
  requireEvidence(
    object &&
      typeof object === "object" &&
      !Array.isArray(object) &&
      Object.keys(object).every((k) => allowed.includes(k)),
  );
}
// One by-ID response only. No reported pending refresh, grouping, cursor or
// partial result. This does not establish that the original read was free.
export function publicationEvidence(db, selection, page) {
  const { profile, targets } = select(db, selection);
  fields(page, ["data", "pagination", "meta"]);
  const { data, pagination, meta } = page;
  fields(meta, [
    "entity",
    "granularity",
    "stale",
    "staleSince",
    "fromDate",
    "toDate",
    "total",
    "missingIds",
    "analyticsOff",
    "syncRequestedAccountIds",
  ]);
  fields(pagination, ["hasMore", "nextCursor"]);
  requireEvidence(
    meta?.entity === "posts" &&
      meta.granularity === "total" &&
      meta.stale === false &&
      meta.staleSince === null &&
      empty(meta.missingIds) &&
      meta.fromDate === null &&
      meta.toDate === null &&
      meta.total === null &&
      (!("analyticsOff" in meta) || empty(meta.analyticsOff)) &&
      (!("syncRequestedAccountIds" in meta) ||
        empty(meta.syncRequestedAccountIds)) &&
      pagination?.hasMore === false &&
      pagination.nextCursor === null &&
      Array.isArray(data) &&
      data.length === targets.size,
  );
  const seen = new Set(),
    native = new Set();
  const observed = instant(selection.observedAt);
  const evidence = [];
  for (const row of data) {
    fields(row, [
      "postId",
      "externalPostId",
      "platform",
      "profileId",
      "accountId",
      "platformPostId",
      "platformPostUrl",
      "isOwner",
      "isAd",
      "syncStatus",
      "syncError",
      "publishedAt",
      "lastSyncedAt",
      "metrics",
    ]);
    const {
      postId,
      accountId,
      platform,
      externalPostId,
      platformPostId,
      metrics,
    } = row;
    const target = JSON.stringify([postId, accountId]);
    const identity = JSON.stringify([platform, accountId, platformPostId]);
    requireEvidence(
      row.profileId === profile &&
        validId(postId) &&
        validId(accountId) &&
        targets.has(target) &&
        targets.get(target) === platform &&
        validId(externalPostId) &&
        !seen.has(externalPostId) &&
        validId(platformPostId) &&
        !native.has(identity) &&
        row.isOwner === true &&
        row.isAd === false &&
        row.syncStatus === "synced" &&
        row.syncError === null,
    );
    targets.delete(target);
    seen.add(externalPostId);
    native.add(identity);
    const published = instant(row.publishedAt),
      synced = instant(row.lastSyncedAt);
    requireEvidence(published <= synced && synced <= observed);
    requireEvidence(
      metrics && typeof metrics === "object" && !Array.isArray(metrics),
    );
    const readings = {};
    for (const key of keys) {
      const value = Object.hasOwn(metrics, key) ? metrics[key] : null;
      requireEvidence(
        value === null || (Number.isSafeInteger(value) && value >= 0),
      );
      readings[key] = value;
    }
    // A provider sync is not an interaction time. Never sum these readings into monthly totals.
    evidence.push({
      postId,
      accountId,
      platform,
      publishedAt: row.publishedAt,
      lastSyncedAt: row.lastSyncedAt,
      observedAt: selection.observedAt,
      readings,
    });
  }
  requireEvidence(!targets.size);
  return evidence;
}
