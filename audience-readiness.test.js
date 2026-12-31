import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audienceReadiness, restoreRoster } from "./audience-readiness.js";
import {
  stageMatches,
  matchReview,
  refreshMatches,
} from "./profile-matches.js";
import { testApi } from "./fixtures/isolated-api.mjs";

const now = new Date("2026-12-31T12:00:00Z");
const synced = "2026-12-02T09:30:00.123Z";
const post = (i, n, destinations = [0]) => ({
  id: "publication-" + i + "-" + n,
  remote: true,
  status: "Published",
  caption: "private text",
  accounts: destinations.map((j) => "acct-" + i + "-" + j),
  historicalChannels: destinations.map(
    (j) => ["instagram", "linkedin", "twitter", "facebook"][j],
  ),
});
function client(i) {
  const id = "internal-" + i;
  return {
    id,
    workspace: id,
    name: "Fictional " + i,
    zone: "America/Phoenix",
    matchState: "review",
    profiles: ["profile-" + i],
    accounts: ["instagram", "linkedin", "twitter", "facebook"].map(
      (platform, j) => ({
        id: "acct-" + i + "-" + j,
        profileId: "profile-" + i,
        displayName: "Page " + j,
        platform,
        status: j === 3 ? "Reconnect" : "connected",
      }),
    ),
    posts: [
      post(i, 0),
      post(i, 1, [0, 1]),
      post(i, 2, [1, 2]),
      post(i, 3, [0, 3]),
    ],
  };
}
function seed(size = 1) {
  let db = refreshMatches({
    clients: Array.from({ length: size }, (_, i) => client(i)),
    postsSyncedAt: synced,
  });
  for (const c of db.clients)
    db = stageMatches(db, c.id, {
      confirm: true,
      revision: matchReview(db, c.id).revision,
      pairs: [{ profile: c.profiles[0], workspace: c.id }],
    });
  return refreshMatches(db, true);
}
const screen = (db) => audienceReadiness(db, now);
const accounts = (db) => screen(db).clients[0].accounts;

test("screen 100 clients once from saved records, counting whole supported cross-posts per account", () => {
  const db = seed(100);
  for (const [i, c] of db.clients.entries()) {
    for (let j = 4; j < 34; j++) c.posts.push(post(i, j));
  }
  const before = structuredClone(db);
  const result = screen(db);
  assert.deepEqual(db, before);
  assert.equal(result.clients.length, 100);
  for (const c of result.clients) {
    assert.equal(c.reason, null);
    assert.deepEqual(
      c.accounts.map((a) => [a.network, a.reason, a.posts]),
      [
        ["instagram", "candidate", 32],
        ["linkedin", "candidate", 1],
        ["other", "unsupported", null],
        ["facebook", "connection", null],
      ],
    );
  }
  assert.equal(result.postsSyncedAt, synced);
  assert.doesNotMatch(
    JSON.stringify(result),
    /publication-|profile-|internal-|acct-|private text|caption|reviewerLink/,
  );
});

test("unconfirmed, moved, held and ambiguous clients reveal no account details", () => {
  for (const change of [
    (db, c) => delete c.matchState,
    (db, c) => (c.matchState = "pending"),
    (db, c) => (c.matchMissing = true),
    (db, c) => (c.reportingHold = true),
    (db, c) => c.profiles.push("another"),
    (db, c) => delete c.workspace,
    (db, c) => (c.workspace = "other"),
    (db, c) => (c.accounts[0].username = "renamed"),
    (db, c) => db.clients.push({ ...client(4), workspace: c.workspace }),
    (db, c) => db.clients.push({ ...client(4), id: c.id }),
    (db, c) => db.clients.push({ ...client(4), profiles: c.profiles }),
    (db, c) =>
      db.clients.push({
        ...client(4),
        accounts: [c.accounts[0]],
        agencyOnly: true,
      }),
    (db) => db.profileHistory.unshift(["account:acct-0-0", "another"]),
    (db) => db.profileHistory.push(["profile:profile-0", "internal-0"]),
    (db) => db.matchSets[0].outstanding.push("profile-0"),
    (db) =>
      db.matchSets.push({
        members: ["absent"],
        pairs: [{ profile: "p2", workspace: "internal-0" }],
        state: "confirmed",
        outstanding: [],
      }),
    (db) => (db.matchSets[0].roster = "stale"),
  ]) {
    const db = seed();
    change(db, db.clients[0]);
    const row = screen(db).clients.find((c) => c.name === "Fictional 0");
    assert.ok(row.reason, String(change));
    assert.deepEqual(row.accounts, [], String(change));
  }
  const db = seed(3);
  db.clients[0].agencyOnly = true;
  db.clients[1].demo = true;
  assert.deepEqual(
    screen(db).clients.map((c) => c.name),
    ["Fictional 2"],
  );
});

test("an invalid, unsupported, repeated or hidden destination disqualifies the entire post, not other posts", () => {
  for (const change of [
    (p) => (p.agencyOnly = true),
    (p) => (p.remote = false),
    (p) => (p.status = "Partial"),
    (p) => (p.id = ""),
    (p) => (p.accounts[1] = "gone"),
    (p) => (p.accounts[1] = p.accounts[0]),
    (p) => p.historicalChannels.reverse(),
    (p) => delete p.historicalChannels,
    (p, db) => db.clients[0].posts.push({ ...p, agencyOnly: true }),
    (p, db) =>
      db.clients[0].posts.push({ ...p, remote: false, status: "Draft" }),
    (p, db) =>
      db.clients.push({ ...client(15), agencyOnly: true, posts: [{ ...p }] }),
  ]) {
    const db = seed();
    change(db.clients[0].posts[1], db);
    const [a, b] = accounts(db);
    assert.equal(a.posts, 1, String(change));
    assert.equal(b.posts, 0);
    assert.equal(b.reason, "empty");
  }
});

test("an unknown, future or locally outdated import is never evidence for a pilot", () => {
  const db = seed();
  for (const source of [
    null,
    "12:00Z",
    "2026-12-01",
    "2026-12-31T13:00Z",
    "2026-13-01T00:00:00Z",
  ]) {
    db.postsSyncedAt = source;
    assert.equal(screen(db).postsSyncedAt, null);
    assert.equal(accounts(db)[0].reason, "unknown");
    assert.equal(accounts(db)[0].posts, null);
  }
  db.postsSyncedAt = "2026-12-01T06:59:59.999Z";
  assert.equal(accounts(db)[0].reason, "stale");
  db.postsSyncedAt = "2026-12-01T07:00:00.000Z";
  assert.equal(accounts(db)[0].reason, "candidate");
});

test("saved pending invitations and unresolved evidence stay private across reloads", () => {
  const db = seed(2);
  db.clients[0].invites = [
    { expiresAt: "2027-01-01T00:00:00Z", url: "https://example.test/hidden" },
  ];
  const pending = screen(db).clients[0];
  assert.equal(pending.reason, "invitation");
  assert.deepEqual(pending.accounts, []);
  for (const value of [
    "invalid",
    "2026-02-30T00:00:00Z",
    "2026-02-20",
    "2026-12-03T00:00:00",
    null,
  ]) {
    db.clients[0].invites[0].expiresAt = value;
    assert.deepEqual(accounts(db), [], String(value));
  }
  db.clients[0].invites[0].expiresAt = "2026-12-20T00:00:00Z";
  assert.equal(accounts(db)[0].reason, "candidate");

  db.profileHistory.unshift(["account:acct-0-0", "another"]);
  restoreRoster(db);
  const restored = restoreRoster(structuredClone(db));
  assert.deepEqual(accounts(restored), []);
  assert.equal(screen(restored).clients[1].reason, null);
});

test("the first occurrence of a repeated midnight is in the new month", () => {
  const db = seed();
  const client = db.clients[0];
  client.zone = "America/Havana";
  client.matchState = "review";
  db.matchSets = [];
  const current = refreshMatches(db);
  const assigned = stageMatches(current, client.id, {
    revision: matchReview(current, client.id).revision,
    confirm: true,
    pairs: [{ profile: client.profiles[0], workspace: client.id }],
  });
  const checked = refreshMatches(assigned, true);
  checked.postsSyncedAt = "2026-11-01T04:10:00Z";
  assert.equal(
    audienceReadiness(checked, new Date("2026-11-10T17:00:00Z")).clients[0]
      .accounts[0].reason,
    "candidate",
  );
});

test("a different input order cannot swap identical account labels", () => {
  const db = seed();
  const c = db.clients[0];
  for (const a of c.accounts) a.displayName = "Similar Page";
  const ready = refreshMatches({
    ...db,
    matchSets: [],
    clients: [{ ...c, matchState: "review" }],
  });
  const checked = refreshMatches(
    stageMatches(ready, c.id, {
      revision: matchReview(ready, c.id).revision,
      confirm: true,
      pairs: [{ profile: c.profiles[0], workspace: c.id }],
    }),
    true,
  );
  const result = accounts(checked);
  checked.clients[0].accounts.reverse();
  assert.deepEqual(accounts(checked), result);
  assert.equal(new Set(result.map((r) => r.name)).size, 4);
});

test("stored contradictions survive server normalization and identifier-derived names stay private", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-screen-history-"));
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(dir, "private"));
  const db = seed(5);
  db.postsSyncedAt = new Date().toISOString();
  db.profileHistory.unshift(["account:acct-0-0", "another"]);
  db.profileHistory = db.profileHistory.filter(
    ([k]) => k !== "profile:profile-1",
  );
  db.matchSets.find((s) => s.members.includes("internal-2")).outstanding = [
    "profile-2",
  ];
  db.matchSets.push({
    members: ["absent"],
    pairs: [{ profile: "retired", workspace: "internal-3" }],
    state: "confirmed",
    outstanding: [],
  });
  db.clients.push({
    id: "raw-provider",
    name: "raw-provider",
    profiles: ["raw-provider"],
    accounts: [],
    posts: [],
  });
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(db));
  api = await testApi(dir);
  const base = "http://127.0.0.1:" + api.port + "/api/";
  const login = await fetch(base + "login", {
    method: "POST",
    headers: { "x-sdm": "1", "content-type": "application/json" },
    body: JSON.stringify({ password: "temporary-test" }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const result = await (
    await fetch(base + "agency/audience-readiness", { headers: { cookie } })
  ).json();
  assert.deepEqual(
    result.clients.filter((c) => c.accounts.length).map((c) => c.name),
    ["Fictional 4"],
  );
  assert.doesNotMatch(JSON.stringify(result), /raw-provider/);
});

test("a writable agency session can screen saved accounts without fetching, saving or returning identifiers", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-readiness-"));
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "private"),
    file = join(root, "state.json");
  mkdirSync(root);
  const db = seed();
  db.postsSyncedAt = new Date().toISOString();
  const c = db.clients[0];
  const grant = (token) => ({ token, expires: Date.now() + 60000 });
  c.link = grant("editor");
  c.reviewerLink = grant("reviewer");
  c.connectLink = grant("connect");
  c.notes = "private note";
  const stored = JSON.stringify(db);
  writeFileSync(file, stored);
  let requests = 0;
  api = await testApi(dir, { matching: true, traceProviders: true });
  api.child.on("message", (m) => {
    if (m === "mock-fetch") requests++;
  });
  const base = "http://127.0.0.1:" + api.port + "/api/";
  const endpoint = base + "agency/audience-readiness";
  const login = await fetch(base + "login", {
    method: "POST",
    headers: { "x-sdm": "1", "content-type": "application/json" },
    body: JSON.stringify({ password: "temporary-test" }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  for (const headers of [
    {},
    { cookie, "x-client": "" },
    { cookie, "x-client": "editor" },
    { cookie, "x-client": "reviewer" },
    { cookie, "x-connection": "connect" },
  ]) {
    const response = await fetch(endpoint, { headers });
    assert.equal(response.status, 403);
    assert.doesNotMatch(await response.text(), /Fictional|Page 0/);
  }
  for (let i = 0; i < 2; i++) {
    const response = await fetch(endpoint, { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /private, no-store/);
    const result = await response.json();
    assert.deepEqual(result, audienceReadiness(db));
    assert.deepEqual(Object.keys(result).sort(), ["clients", "postsSyncedAt"]);
    assert.deepEqual(Object.keys(result.clients[0]).sort(), [
      "accounts",
      "name",
      "reason",
    ]);
    assert.deepEqual(Object.keys(result.clients[0].accounts[0]).sort(), [
      "name",
      "network",
      "posts",
      "reason",
    ]);
    assert.doesNotMatch(
      JSON.stringify(result),
      /private|editor|reviewer|acct-|profile-|internal-|publication-/,
    );
  }
  await api.stop();
  api = null;
  assert.equal(requests, 0);
  assert.equal(readFileSync(file, "utf8"), stored);
  assert.ok(!readdirSync(root).includes("state.json.gz"));
});
