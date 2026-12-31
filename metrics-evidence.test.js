import assert from "node:assert/strict";
import test from "node:test";
import { publicationEvidence } from "./fixtures/metrics-evidence.mjs";
import { fromRemote } from "./providers.js";
import {
  refreshMatches,
  matchReview,
  stageMatches,
} from "./profile-matches.js";

function example() {
  const c = {
    id: "c1",
    workspace: "c1",
    name: "Fictional Finch",
    zone: "America/Phoenix",
    profiles: ["p1"],
    accounts: ["instagram", "facebook"].map((platform, i) => ({
      id: "channel" + i,
      profileId: "p1",
      platform,
      status: "connected",
    })),
  };
  c.posts = fromRemote(c, [
    {
      id: "post",
      updatedAt: "2026-10-01T11:00:00Z",
      scheduledFor: "2026-10-01T05:30:00Z",
      content: "Private caption",
      status: "published",
      platforms: c.accounts.map(({ id, profileId, platform }) => ({
        accountId: id,
        profileId,
        platform,
      })),
    },
  ]);
  c.matchState = "review";
  const start = refreshMatches({
    clients: [
      c,
      {
        id: "c2",
        workspace: "c2",
        name: "Fictional Elm",
        zone: "UTC",
        profiles: ["p2"],
        accounts: [],
        posts: [],
      },
    ],
  });
  const db = refreshMatches(
    stageMatches(start, c.id, {
      revision: matchReview(start, c.id).revision,
      confirm: true,
      pairs: [{ profile: "p1", workspace: c.id }],
    }),
    true,
  );
  const selection = {
    clientId: "c1",
    postIds: ["post"],
    observedAt: "2026-11-02T12:30:00Z",
  };
  const page = {
    data: c.accounts.map(({ id, platform }, i) => ({
      profileId: "p1",
      accountId: id,
      postId: "post",
      externalPostId: "sync" + i,
      platformPostId: "native" + i,
      platformPostUrl: "https://example.org/not-for-reports",
      platform,
      publishedAt: "2026-10-01T08:15:00.000Z",
      lastSyncedAt: i ? "2026-11-02T07:00:00.000Z" : "2026-11-01T01:00:00.000Z",
      syncStatus: "synced",
      syncError: null,
      isOwner: true,
      isAd: false,
      metrics: {
        likes: i ? 19 : 0,
        comments: i ? null : 3,
        impressions: 9,
        reach: null,
        unknownMeasure: 7,
      },
    })),
    pagination: { hasMore: false, nextCursor: null },
    meta: {
      entity: "posts",
      granularity: "total",
      missingIds: [],
      total: null,
      fromDate: null,
      toDate: null,
      stale: false,
      staleSince: null,
    },
  };
  return { db, c: db.clients[0], selection, page, row: page.data[0] };
}
function reject(mutations) {
  for (const change of mutations) {
    const sample = example();
    change(sample);
    assert.throws(
      () => publicationEvidence(sample.db, sample.selection, sample.page),
      /Metrics unavailable/,
      String(change),
    );
  }
}

test("synthetic v2 totals attach to exact publications, not scheduled months or cross-network sums", () => {
  const { db, c, selection, page } = example();
  const before = structuredClone({ db, page });
  assert.equal(c.posts[0].when.slice(0, 7), "2026-09");
  const readings = publicationEvidence(db, selection, page);
  assert.equal(readings.length, 2);
  assert.equal(readings[0].publishedAt, "2026-10-01T08:15:00.000Z");
  assert.equal(readings[0].lastSyncedAt, "2026-11-01T01:00:00.000Z");
  assert.deepEqual(readings[0].readings, {
    likes: 0,
    comments: 3,
    shares: null,
    saves: null,
    impressions: 9,
    reach: null,
    clicks: null,
  });
  const reversed = publicationEvidence(db, selection, {
    ...page,
    data: [...page.data].reverse(),
  });
  assert.deepEqual(reversed, [readings[1], readings[0]]);
  assert.equal(reversed[0].accountId, "channel1");
  assert.equal(reversed[0].readings.likes, 19);
  assert.equal(reversed[0].readings.comments, null);
  assert.equal(reversed[0].lastSyncedAt, "2026-11-02T07:00:00.000Z");
  assert.doesNotMatch(
    JSON.stringify(readings),
    /caption|unknownMeasure|postUrl|https:|Fictional|native0|sync1|engagementRate/i,
  );
  assert.deepEqual({ db, page }, before);
});

test("two sources on one account keep their own readings but cannot reuse a native publication", () => {
  const { db, c, selection, page, row } = example();
  c.posts.push({
    ...c.posts[0],
    id: "post2",
    accounts: ["channel0"],
    historicalChannels: ["instagram"],
  });
  selection.postIds.push("post2");
  const next = {
    ...row,
    postId: "post2",
    externalPostId: "second",
    platformPostId: "separate",
    metrics: { likes: 83 },
  };
  page.data.unshift(next);
  const result = publicationEvidence(db, selection, page);
  assert.deepEqual(
    result.map((r) => [r.postId, r.accountId, r.readings.likes]),
    [
      ["post2", "channel0", 83],
      ["post", "channel0", 0],
      ["post", "channel1", 19],
    ],
  );
  next.platformPostId = row.platformPostId;
  assert.throws(
    () => publicationEvidence(db, selection, page),
    /Metrics unavailable/,
  );
});

test("synthetic provider ownership cannot be inferred from names, IDs alone or stale assignments", () => {
  reject([
    ({ c }) => (c.matchState = "pending"),
    ({ c }) => delete c.matchState,
    ({ db }) => (db.matchSets[0].roster = "stale"),
    ({ db }) => db.matchSets[0].pairs.push({ profile: "p2", workspace: "c1" }),
    ({ db }) =>
      db.matchSets.push({
        members: ["c2"],
        pairs: [{ profile: "p2", workspace: "c1" }],
        state: "confirmed",
        outstanding: [],
      }),
    ({ db }) => db.profileHistory.unshift(["profile:p1", "c2"]),
    ({ db }) => db.profileHistory.unshift(["account:channel0", "c2"]),
    ({ c }) => (c.accounts[0].username = "changed"),
    ({ c }) => (c.accounts[0].profileId = "p2"),
    ({ c }) => c.accounts.push({ ...c.accounts[0] }),
    ({ row }) => (row.accountId = "foreign"),
    ({ db, c }) =>
      db.clients[1].posts.push({ ...c.posts[0], agencyOnly: true }),
    ({ c }) => (c.reportingHold = true),
    ({ c }) => (c.matchMissing = true),
    ({ c }) => (c.demo = true),
    ({ c }) => c.profiles.push("p2"),
    ({ db }) => db.clients[1].profiles.push("p1"),
    ({ db, c }) => db.clients[1].accounts.push(c.accounts[0]),
    ({ db, c }) => db.clients[1].posts.push(c.posts[0]),
    ({ db }) => (db.clients[1].name = "Fictional Finch LLC"),
    ({ db }) => (db.profileHistory = []),
    ({ db }) =>
      (db.matchSets = [
        {
          members: ["c1"],
          pairs: [{ profile: "p1", workspace: "c2" }],
          state: "confirmed",
          outstanding: [],
        },
      ]),
    ({ selection }) => (selection.clientId = "c2"),
    ({ selection }) => selection.postIds.push("post"),
    ({ selection }) =>
      (selection.postIds = Array.from({ length: 101 }, (_, i) => String(i))),
    ({ c }) => (c.posts[0].agencyOnly = true),
    ({ c }) => (c.posts[0].status = "Partial"),
    ({ c }) => (c.posts[0].remote = false),
    ({ c }) => c.posts[0].historicalChannels.reverse(),
    ({ c, page }) => {
      c.accounts[0].platform =
        c.posts[0].historicalChannels[0] =
        page.data[0].platform =
          "twitter";
    },
  ]);
});

test("foreign, repeated, stale or incomplete publications quarantine the entire synthetic selection", () => {
  reject([
    ({ page }) => (page.error = "failed"),
    ({ page }) => (page.meta.groupBy = "post"),
    ({ page }) => (page.data[0] = null),
    ({ row }) => (row.error = "failed"),
    ({ row }) => (row.postId = null),
    ({ row }) => (row.profileId = null),
    ({ row }) => (row.profileId = "p2"),
    ({ row }) => (row.platform = "facebook"),
    ({ row }) => (row.accountId = "channel1"),
    ({ row }) => (row.isOwner = null),
    ({ row }) => (row.isAd = true),
    ({ row }) => (row.isAd = null),
    ({ row }) => (row.syncStatus = "unavailable"),
    ({ row }) => (row.syncStatus = "pending"),
    ({ row }) => (row.syncError = { code: "revoked", message: "private" }),
    ({ row }) => (row.externalPostId = "sync1"),
    ({ row }) => (row.platformPostId = null),
    ({ page }) => page.data.pop(),
    ({ page }) => (page.data[1] = page.data[0]),
    ({ page }) => (page.pagination.nextCursor = "more"),
    ({ page }) => (page.meta.stale = true),
    ({ page }) => (page.meta.entity = "accounts"),
    ({ page }) => (page.meta.granularity = "day"),
    ({ page }) => (page.meta.missingIds = ["unknown"]),
    ({ page }) => (page.meta.syncRequestedAccountIds = ["channel0"]),
    ({ page }) => (page.meta.analyticsOff = [{}]),
    ({ page }) => (page.meta.metricsSample = { posts: 1, limit: 20 }),
  ]);
});

test("no invalid dates, coerced numbers or invented values in the offline metrics exercise", () => {
  reject([
    ({ row }) => (row.publishedAt = "12:00:00Z"),
    ({ row }) => (row.publishedAt = "2026-02-29T12:00:00Z"),
    ({ row }) => (row.publishedAt = "2026-10-01T24:00:00Z"),
    ({ row }) => (row.lastSyncedAt = "2026-09-01T00:00:00Z"),
    ({ row }) => (row.lastSyncedAt = "2026-12-01T00:00:00Z"),
    ({ row }) => (row.lastSyncedAt = null),
    ({ row }) => (row.metrics = null),
    ...["0", true, -1, NaN, Infinity, 0.3, Number.MAX_SAFE_INTEGER + 1].map(
      (value) =>
        ({ row }) =>
          (row.metrics.likes = value),
    ),
  ]);
});
