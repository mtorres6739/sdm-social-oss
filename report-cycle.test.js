import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  reviewSnapshot,
  currentException,
  reportDecision,
  reviewPreview,
  needsReview,
} from "./client/report-cycle.js";
import { reportRows, reportDay } from "./client/analytics.js";
import {
  exceptionQueue,
  exceptionDestination,
} from "./client/report-exceptions.js";
import { testApi } from "./fixtures/isolated-api.mjs";
import { syncImpact } from "./sync-impact.js";

const month = "2025-02";
const date = "2025-03-01T07:10:00.000Z";
const config = {
  now: new Date("2025-03-01T08:00:00Z"),
  digest: (s) => createHash("sha256").update(s).digest("hex"),
};
const post = (status = "Published", when = "2025-02-12T14:30", other = {}) => ({
  id: "duplicate-post",
  caption: "private caption",
  accounts: ["a"],
  media: [],
  status,
  when,
  ...other,
});
const client = (id = "a", extra = {}) => ({
  id,
  name: "Studio " + id,
  zone: "America/Phoenix",
  profiles: ["profile-" + id],
  accounts: [{ id: "a", platform: "instagram", status: "connected" }],
  notes: "private note",
  posts: [post()],
  ...extra,
});
const seed = (...clients) => ({ clients, postsSyncedAt: date });
const inspect = (db, id = "a", period = month) =>
  reviewSnapshot(db, period, id, config);
const list = (db, period = "latest", opt = config) =>
  reviewSnapshot(db, period, undefined, opt).rows;
const decide = (db, action, revision, id = "a", period = month) =>
  reportDecision(db, period, id, { action, revision }, config);
const approve = (db) => decide(db, "approve", inspect(db).review.revision);
const forbidden =
  /private caption|private note|profile-a|profile-b|sdm-data|<script|href=|src=|<iframe|https?:/i;

test("recurring review prepares all 100 clients by local month in one read, without creating receipts", () => {
  const clients = Array.from({ length: 100 }, (_, i) =>
    client(String(i), {
      zone: i === 0 ? "America/Anchorage" : "America/Phoenix",
    }),
  );
  clients[1].zone = "invalid";
  clients[2].profiles = [];
  clients[3].matchState = "pending";
  clients[4].posts = [post("Published", "")];
  const db = seed(
    ...clients,
    client("demo", { demo: true }),
    client("archive", { agencyOnly: true }),
  );
  const before = structuredClone(db),
    rows = list(db);
  assert.equal(rows.length, 100);
  assert.equal(rows[0].review.month, "2025-01");
  assert.equal(rows[1].review.month, null);
  assert.equal(rows[5].review.month, "2025-02");
  assert.equal(rows.filter(needsReview).length, 96);
  assert.equal(reportRows(rows, { filter: "blocked" }).length, 4);
  assert.equal(
    reportRows(rows, { filter: "pending", query: "Studio 9" }).length,
    11,
  );
  assert.equal(
    list(db, "latest", { ...config, now: new Date("2025-03-01T09:01:00Z") })[0]
      .review.state,
    "blocked",
  );
  assert.equal(
    list(db, "latest", { ...config, now: new Date("2025-04-02T12:00Z") })[0]
      .review.month,
    "2025-03",
  );
  assert.doesNotMatch(
    JSON.stringify(rows),
    /profile-|private caption|preview|revision|daily|instagram|networks|brand/,
  );
  assert.deepEqual(db, before);
  assert.throws(() => inspect(db, "0", "latest"), { status: 400 });
});

test("only an approved, exact revision releases a clean isolated file; reopening invalidates older tabs", () => {
  const db = seed(
    client("a", { name: "Twin", matchState: "confirmed" }),
    client("b", { name: "Twin", matchState: "confirmed" }),
  );
  const draft = inspect(db),
    v = draft.review.revision;
  assert.equal(draft.review.state, "pending");
  assert.match(draft.preview, /Draft · Not approved/);
  assert.match(draft.preview, /review-guard/);
  assert.doesNotMatch(JSON.stringify(draft), forbidden);
  assert.throws(() => decide(db, "export", v), { status: 409 });
  assert.throws(() => decide(db, "approve", v, "b"), { status: 409 });
  assert.throws(() => decide(db, "approve", v, "a", "2025-01"), {
    status: 409,
  });
  const { next, snapshot } = approve(db);
  assert.equal(db.reportReviews, undefined);
  assert.equal(snapshot.review.state, "approved");
  assert.equal(inspect(next, "b").review.state, "pending");
  assert.equal(list(next)[0].review.state, "approved");
  assert.doesNotMatch(
    JSON.stringify(next.reportReviews),
    /private|<html|profile-|Twin/,
  );
  assert.throws(() => decide(next, "approve", v), { status: 409 });
  assert.throws(() => decide(next, "export", v), { status: 409 });
  const approved = snapshot.review.revision;
  const out = decide(next, "export", approved);
  assert.equal(reviewPreview(out.document, true), snapshot.preview);
  assert.match(out.document, /Twin · Workspace 1/);
  assert.doesNotMatch(
    out.document,
    /Workspace 2|Not approved|review-guard|approvedAt|revision/,
  );
  assert.doesNotMatch(out.document, forbidden);
  const reopened = decide(next, "reopen", approved);
  assert.equal(reopened.snapshot.review.state, "pending");
  assert.equal(reopened.next.reportReviews.length, 1);
  assert.throws(() => decide(reopened.next, "approve", v), { status: 409 });
  assert.throws(() => decide(reopened.next, "export", approved), {
    status: 409,
  });
  assert.notEqual(approve(reopened.next).snapshot.review.revision, approved);
});

test("same-minute sync, ownership drift, brand changes and changed report output require fresh decisions", () => {
  const { next, snapshot } = approve(seed(client()));
  const v = snapshot.review.revision;
  for (const change of [
    (db) => (db.postsSyncedAt = "2025-03-01T07:10:00.001Z"),
    (db) => (db.clients[0].profiles = ["replacement"]),
    (db) => (db.clients[0].creativeKit = { primary: "#002abc" }),
    (db) => (db.clients[0].posts[0].when = "2025-02-13T13:00"),
    (db) => (db.clients[0].accounts[0].platform = "linkedin"),
    (db) => (db.clients[0].name = "Other"),
  ]) {
    const db = structuredClone(next);
    change(db);
    assert.equal(inspect(db).review.state, "changed");
    assert.equal(list(db)[0].review.state, "changed");
    assert.throws(() => decide(db, "export", v), { status: 409 });
    assert.equal(approve(db).snapshot.review.state, "approved");
  }
  next.clients[0].posts.push(post("Failed", "", { agencyOnly: true }));
  next.clients[0].notes = "other internal note";
  assert.equal(inspect(next).review.state, "approved");
});

test("incomplete evidence, holds and ambiguous IDs cannot be approved or exported", () => {
  const { next, snapshot } = approve(seed(client()));
  for (const extra of [
    { agencyOnly: true },
    { demo: true },
    { matchState: "review" },
    { reportingHold: true },
  ]) {
    const db = structuredClone(next);
    Object.assign(db.clients[0], extra);
    assert.throws(() => decide(db, "export", snapshot.review.revision));
  }
  const duplicates = {
    ...next,
    clients: [
      client("a", { matchState: "confirmed" }),
      client("a", { matchState: "confirmed" }),
    ],
  };
  assert.ok(
    list(duplicates).every((r) => r.blocked && r.review.state === "blocked"),
  );
  assert.throws(() => inspect(duplicates), { status: 404 });
  for (const db of [
    { ...next, postsSyncedAt: "2025-03-01T06:59:00Z" },
    { ...next, postsSyncedAt: null },
    seed(client("a", { profiles: [] })),
    seed(client("a", { zone: "bad" })),
    seed(
      client("a", { posts: [post(), post("Published", "2025-02-31T10:00")] }),
    ),
  ]) {
    const b = inspect(db);
    assert.equal(b.review.state, "blocked");
    assert.equal(b.report.delta, null);
    assert.match(b.preview, /Draft · Not approved/);
    assert.equal(b.review.revision, undefined);
    for (const action of ["approve", "export"])
      assert.throws(() => decide(db, action, snapshot.review.revision), {
        status: 409,
      });
  }
  assert.equal(inspect(next, "a", "2025-03").review.state, "blocked");
  assert.equal(
    inspect(seed(client("a", { posts: [post(), post("Draft", "")] }))).review
      .state,
    "pending",
  );
  for (const action of ["send", "approveAll", null])
    assert.throws(() => decide(next, action, "x"), { status: 400 });
});

test("offline decisions stay in one copy and do not carry into another tab or practice", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => delete globalThis.document,
  );
  const db = seed(client()),
    original = structuredClone(db);
  const path = "/api/agency/analytics/" + month + "?client=a",
    url = "/api/agency/reports/" + month + "/a";
  const read = (workspace) => portableRequest(path, null, workspace);
  const draft = await read(db);
  const action = (action, revision) =>
    portableRequest(url, { action, revision }, db);
  assert.match(draft.preview, /Offline snapshot/);
  assert.doesNotMatch(draft.review.revision, /profile|html|Studio/);
  const approved = await action("approve", draft.review.revision);
  assert.equal((await read(db)).review.state, "approved");
  assert.equal((await read(structuredClone(db))).review.state, "pending");
  assert.match(
    (await action("export", approved.review.revision)).document,
    /Offline snapshot/,
  );
  assert.deepEqual(db, original);
  for (const path of [url, "/api/agency/analytics/latest"])
    await assert.rejects(portableRequest(path, {}, { ...db, demo: true }), {
      status: 403,
    });
});

test("exception counts include inspectable drafts and concealed holds, not warnings, hidden history or changed approvals", () => {
  const roster = Array.from({ length: 100 }, (_, i) =>
    client(
      String(i),
      i < 30
        ? {
            posts: [
              post("Published", ""),
              post("Draft", ""),
              post("Published", "", { agencyOnly: true }),
            ],
          }
        : {},
    ),
  );
  roster[30].matchState = "review";
  roster[31].matchState = "pending";
  roster[32].reportingHold = true;
  roster[33].zone = "unknown";
  roster[34].profiles = [];
  roster[35].posts = [post("Failed"), post("Partial"), post("Draft", "")];
  roster[36].posts = [
    post("Published", "bad"),
    post("Published", "2025-02-29T10:00"),
  ];
  const db = seed(...roster);
  db.reportReviews = [{ client: "37", month, content: "older", version: 1 }];
  const rows = list(db);
  assert.equal(rows[37].review.state, "changed");
  assert.equal(rows[35].review.state, "pending");
  assert.equal(rows[0].review.missingDates, 1);
  const queue = exceptionQueue(rows, "", true);
  assert.equal(queue.total, 36);
  assert.deepEqual(queue.counts, {
    ownership: 2,
    sync: 2,
    clock: 1,
    dates: 31,
    wait: 0,
  });
  assert.equal(queue.items[0].id, "30");
  assert.equal(queue.items.at(-1).review.code, "dates");
  const dates = exceptionQueue(
    reportRows(rows, { filter: "blocked" }),
    "dates",
    true,
  );
  assert.equal(dates.items.length, 31);
  assert.equal(dates.items[0].id, "36");
  assert.equal(
    exceptionQueue(reportRows(rows, { query: "Studio 2" }), "dates", false)
      .items.length,
    11,
  );
  assert.doesNotMatch(
    JSON.stringify(rows),
    /profile-|private note|private caption|duplicate-post|review-guard/,
  );
  assert.ok(
    list(db, "latest", { ...config, offline: true }).every(
      (row) => !row.review.check && !row.review.action,
    ),
  );
  assert.ok(
    list(db, "latest", { ...config, readOnly: true }).every(
      (row) => !row.review.action,
    ),
  );
  const open = list(seed(client()), "2025-03")[0].review;
  assert.equal(open.code, "open");
  assert.equal(open.check, undefined);
});

test("missing IDs and names remain sortable, and duplicate identities cannot route", () => {
  const db = seed(
    client("a"),
    client("a"),
    client("b", { id: null }),
    client("c", { name: undefined }),
    client("d", { name: "" }),
  );
  const rows = exceptionQueue(
    reportRows(list(db), {}),
    "ownership",
    true,
  ).items;
  assert.equal(rows.length, 5);
  assert.ok(
    rows.every(
      (row) => row.label && !row.review.check && row.published === null,
    ),
  );
  assert.throws(() => currentException(db, "latest", "a", "x", config), {
    status: 409,
  });
});

test("date checks use the same calendar predicate, exclude invalid times and require a fully dated sync", () => {
  assert.equal(reportDay("2024-02-29T23:59"), 29);
  for (const when of [
    "2025-02-29T08:01",
    "2025-03-00T10:00",
    "2025-02-28T24:00",
    "",
    null,
  ])
    assert.equal(reportDay(when), 0);
  for (const postsSyncedAt of [
    "00:00Z",
    "2025-03-01",
    "2025-03-01T07:55",
    "2025-03-01T07:59:00+99:99",
    "2025-03-01T08:30:00Z",
    null,
  ]) {
    const db = { ...seed(client()), postsSyncedAt };
    const snapshot = inspect(db);
    assert.equal(snapshot.review.code, "unknown");
    assert.equal(snapshot.review.state, "blocked");
    assert.equal(snapshot.review.revision, undefined);
    assert.equal(snapshot.report.delta, null);
    assert.throws(() => decide(db, "approve", "old"), { status: 409 });
  }
  assert.equal(
    list({ ...seed(client()), postsSyncedAt: "2025-02-28T23:59:59-07:00" })[0]
      .review.code,
    "stale",
  );
  assert.equal(
    list({ ...seed(client()), postsSyncedAt: "2025-03-01T00:01-07:00" })[0]
      .review.state,
    "pending",
  );
});

test("exception navigation pins the exact client, date records, ownership and local reporting period", () => {
  const db = seed(client("a", { posts: [post("Published", "")] }));
  const row = list(db)[0];
  const lookup = (data, options = config) =>
    currentException(data, "latest", "a", row.review.check, options);
  const target = lookup(db);
  const result = { ...target, client: db.clients[0] };
  assert.equal(exceptionDestination(row, result), "All posts");
  for (const patch of [
    { month: "2025-01" },
    { id: "other" },
    { check: "stale" },
    { action: "settings" },
    { client: client("b") },
    { client: client("a", { matchState: "pending" }) },
  ]) {
    assert.equal(exceptionDestination(row, { ...result, ...patch }), null);
  }
  for (const change of [
    (c) => (c.posts[0].id = "replacement"),
    (c) => (c.posts[0].version = "updated"),
    (c) => (c.posts[0].when = "2025-02-26T09:00"),
    (c) => (c.posts[0].agencyOnly = true),
    (c) => (c.reportingHold = true),
    (c) => (c.profiles = ["other"]),
    (c) => (c.matchState = "review"),
    (c) => (c.zone = "UTC"),
    (c) => (c.name = "Other"),
  ]) {
    const copy = structuredClone(db);
    change(copy.clients[0]);
    assert.throws(() => lookup(copy), { status: 409 });
  }
  assert.throws(
    () => lookup(db, { ...config, now: new Date("2025-04-02T02:00Z") }),
    { status: 409 },
  );
  assert.throws(
    () => currentException(db, month, "a", row.review.check, config),
    { status: 409 },
  );
  for (const [extra, destination] of [
    [{ matchState: "review" }, "matches"],
    [{ matchState: "pending" }, "Settings"],
    [{ reportingHold: true }, "Settings"],
  ]) {
    const held = seed(client("a", extra));
    const before = list(held)[0];
    const check = before.review.check;
    const answer = currentException(held, "latest", "a", check, config);
    assert.equal(exceptionDestination(before, answer), destination);
    assert.equal(
      exceptionDestination(before, { ...answer, client: client() }),
      null,
    );
    assert.throws(
      () =>
        currentException(
          seed(client("a", { matchState: "confirmed" })),
          "latest",
          "a",
          check,
          config,
        ),
      { status: 409 },
    );
  }
});

test("impact counts exact current approvals across all months, independently of latest exceptions", () => {
  let db = seed(
    ...Array.from({ length: 100 }, (_, i) => client(String(i))),
    client("demo", { demo: true }),
    client("archived", { agencyOnly: true }),
  );
  const decideAt = (id, period = month, action = "approve") => {
    const revision = inspect(db, id, period).review.revision;
    db = decide(db, action, revision, id, period).next;
  };
  decideAt("0");
  decideAt("0", "2025-01");
  decideAt("1", "2024-12");
  decideAt("2");
  decideAt("2", month, "reopen");
  decideAt("3");
  decideAt("4");
  decideAt("5");
  decideAt("6");
  db.clients[3].name = "Updated brand";
  db.clients[4].matchState = "pending";
  db.clients[5].profiles = [];
  db.clients[6].posts.push(post("Published", ""));
  db.clients[7].zone = "Unknown";
  db.clients.push(client("other"), client("other"));
  db.reportReviews.push({ ...db.reportReviews[0], client: "removed" });
  const initial = structuredClone(db);
  const check = (options = {}) =>
    syncImpact(
      db,
      { zernio: true },
      { ...config, seal: config.digest, ...options },
    );
  const impact = check();
  assert.deepEqual(db, initial);
  assert.equal(impact.clients, 102);
  assert.equal(impact.reports, 3);
  assert.equal(impact.months, 3);
  assert.deepEqual(impact.approvals, [
    { label: "Studio 0", months: ["2025-02", "2025-01"] },
    { label: "Studio 1", months: ["2024-12"] },
  ]);
  assert.deepEqual(impact.blockers.map((b) => b.code).sort(), [
    "dates",
    "identity",
    "identity",
    "pending",
    "profile",
    "zone",
  ]);
  assert.doesNotMatch(JSON.stringify(impact), forbidden);
  const march = check({ now: new Date("2025-04-02T08:01:00Z") });
  assert.equal(march.reports, 3);
  assert.equal(march.blockers.length, 102);
  assert.notEqual(march.revision, impact.revision);
  db.reportReviews.push({ ...db.reportReviews[0], content: null });
  assert.equal(check().reports, 2);
  assert.throws(() => check({ expires: config.now.getTime() }), {
    status: 409,
  });
  assert.throws(() => check({ expires: impact.expires + 1 }), { status: 409 });
});

test("impact keeps full roster identity for historical approvals and disambiguates literal labels", () => {
  const opt = { ...config, seal: config.digest };
  let db = seed(client("a", { name: "Studio" }));
  const period = "2025-01";
  db = decide(
    db,
    "approve",
    inspect(db, "a", period).review.revision,
    "a",
    period,
  ).next;
  db.clients.push(client("b", { name: "Studio" }));
  assert.equal(syncImpact(db, { zernio: true }, opt).reports, 0);
  db.clients.push(client("c", { name: "Studio · Workspace 1" }));
  for (const c of db.clients) c.matchState = "confirmed";
  for (const c of db.clients) {
    db = decide(
      db,
      "approve",
      inspect(db, c.id, period).review.revision,
      c.id,
      period,
    ).next;
    if (c.id === "a")
      assert.deepEqual(syncImpact(db, { zernio: true }, opt).approvals, [
        { label: "Studio · Workspace 1", months: [period] },
      ]);
  }
  const result = syncImpact(db, { zernio: true }, opt);
  assert.equal(result.reports, 3);
  assert.equal(new Set(result.approvals.map((a) => a.label)).size, 3);
});

test("local midnight invalidates a preview even inside its ten-minute window", () => {
  const db = approve(seed(client())).next;
  const impactAt = (t) =>
    syncImpact(
      db,
      { zernio: true },
      {
        ...config,
        seal: config.digest,
        expires: Date.parse("2025-04-01T07:04:00Z"),
        now: new Date(t),
      },
    );
  const before = impactAt("2025-04-01T06:59:59Z");
  const after = impactAt("2025-04-01T07:00:00Z");
  assert.equal(before.expires, after.expires);
  assert.equal(after.reports, 1);
  assert.equal(before.blockers.length, 0);
  assert.equal(after.blockers.length, 1);
  assert.notEqual(before.revision, after.revision);
});

test("same count and labels do not authorize a different client, receipt, post or sync", () => {
  const db = approve(
    seed(client(), client("b", { posts: [post("Published", "")] })),
  ).next;
  const check = (state, sources = { zernio: true }) =>
    syncImpact(state, sources, { ...config, seal: config.digest });
  const { revision, ...visible } = check(db);
  for (const change of [
    (next) => (next.clients[1].posts[0].id = "different"),
    (next) => (next.clients[1].id = "different"),
    (next) => next.reportReviews[0].version++,
    (next) => (next.syncId = "another sync"),
    (next) => (next.clients[0].workspace = true),
  ]) {
    const next = structuredClone(db);
    change(next);
    const { revision: updated, ...shown } = check(next);
    assert.deepEqual(shown, visible);
    assert.notEqual(updated, revision);
  }
  assert.notEqual(check(db, { zuops: true }).revision, revision);
});

test("impact is private, read-only and session-bound. Reconfirm after evidence changes; no provider calls before consent", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-sync-impact-"));
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(dir, "private"));
  const seedDb = approve(seed(client())).next;
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(seedDb));
  api = await testApi(dir, { matching: true, traceProviders: true });
  let calls = 0;
  api.child.on("message", (message) => {
    if (message === "mock-fetch") calls++;
  });
  const base = "http://127.0.0.1:" + api.port + "/api/";
  let cookie = "";
  async function call(path, body = null, status = 200, extra = {}) {
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "x-sdm": "1",
        "content-type": "application/json",
        ...extra,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, status, path);
    if (path === "login") cookie = res.headers.get("set-cookie").split(";")[0];
    if (path === route)
      assert.match(res.headers.get("cache-control"), /no-store/);
    return res.json();
  }
  const route = "agency/sync-impact";
  await call(route, null, 403);
  const login = () => call("login", { password: "temporary-test" });
  await login();
  const original = cookie;
  const impact = await call(route);
  const confirm = ({ revision, expires }) => ({
    confirm: true,
    revision,
    expires,
  });
  const request = confirm(impact);
  assert.equal(impact.reports, 1);
  assert.equal(impact.sources.zernio, true);
  assert.doesNotMatch(
    JSON.stringify(impact),
    /profile-a|caption|note|html|test-private|document|content|sdmsession|post-body/,
  );
  for (const extra of [
    { "x-client": "editor" },
    { "x-client": "reviewer" },
    { "x-connection": "test" },
    { "x-client": "" },
  ]) {
    await call(route, null, 403, extra);
    await call("sync", request, 403, extra);
  }
  for (const invalid of [
    {},
    { ...request, confirm: false },
    { ...request, expires: 0 },
    { ...request, revision: "changed" },
    { ...request, expires: request.expires - 10 },
  ])
    await call("sync", invalid, 409);
  await login();
  await call("sync", request, 409);
  cookie = original;
  const detail = await call("agency/analytics/" + month + "?client=a");
  const reopened = await call("agency/reports/" + month + "/a", {
    action: "reopen",
    revision: detail.review.revision,
  });
  assert.equal((await call(route)).reports, 0);
  await call("sync", request, 409);
  await call("agency/reports/" + month + "/a", {
    action: "approve",
    revision: reopened.review.revision,
  });
  const fresh = await call(route);
  assert.equal(fresh.reports, 1);
  await call("sync", request, 409);
  assert.equal(calls, 0);
  const temporary = join(dir, "private/access.tmp");
  mkdirSync(temporary);
  await call("keys", { ZUOPS_API_KEY: "test-zuops-key" }, 500);
  rmSync(temporary, { recursive: true });
  assert.equal((await call(route)).sources.zuops, false);
  await call("keys", { ZERNIO_API_KEY: "test-private-key" });
  await call("sync", confirm(fresh), 409);
  const before = calls;
  const valid = confirm(await call(route));
  await call("sync", valid);
  assert.ok(calls > before);
  const saved = calls;
  await call("sync", valid, 409);
  assert.equal((await call(route)).reports, 0);
  assert.equal(calls, saved);
});

test("a running sync excludes connection and approval changes, and failed persistence preserves the approved report", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-sync-gate-"));
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(dir, "private"));
  const db = approve(seed(client())).next;
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(db));
  let cookie = "";
  const request = async (path, body, status = 200) => {
    const res = await fetch("http://127.0.0.1:" + api.port + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: { cookie, "x-sdm": "1", "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, status, path);
    if (path === "login") cookie = res.headers.get("set-cookie").split(";")[0];
    return res.json();
  };
  const start = async (pauseSync) => {
    api = await testApi(dir, { matching: true, pauseSync });
    await request("login", { password: "temporary-test" });
  };
  await start(true);
  const endpoint = "agency/sync-impact";
  const detail = "agency/analytics/" + month + "?client=a";
  const approved = await request(detail);
  const { revision, expires } = await request(endpoint);
  const input = { confirm: true, revision, expires };
  const path = join(dir, "private/state.tmp");
  mkdirSync(path);
  const gate = once(api.child, "message", {
    signal: AbortSignal.timeout(5000),
  });
  const sync = request("sync", input, 500);
  try {
    assert.deepEqual(await gate, ["sync-ready", undefined]);
    await request("sync", input, 409);
    await request(endpoint, null, 409);
    await request("keys", { ZUOPS_API_KEY: "test-private-key" }, 409);
    await request("auth/zernio/disconnect", {}, 409);
    await request("auth/zernio/callback", null, 409);
    await request(
      "agency/reports/" + month + "/a",
      { action: "reopen", revision: approved.review.revision },
      409,
    );
  } finally {
    if (api.child.connected) api.child.send("resume");
    await sync;
  }
  rmSync(path, { recursive: true });
  assert.equal((await request(endpoint)).reports, 1);
  await api.stop();
  await start(false);
  const restored = await request(detail);
  assert.equal(restored.postsSyncedAt, approved.postsSyncedAt);
  assert.deepEqual(restored.review, approved.review);
});

test("passwordless local preview cannot inspect or export even a previously approved report", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-preview-"));
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const { next, snapshot } = approve(seed(client()));
  mkdirSync(join(dir, "private"));
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(next));
  // Keep this a static local preview; never launch Vite or read a real build.
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist/index.html"), "<title>Fixture</title>");
  api = await testApi(dir, { localPreview: true });
  const base = "http://127.0.0.1:" + api.port + "/api/";
  const meta = await (await fetch(base + "clients")).json();
  // This mode has the ordinary agency UI flag, but no authenticated operator.
  assert.equal(meta.agency, true);
  assert.equal(meta.preview, true);
  assert.equal((await fetch(base + "agency/sync-impact")).status, 403);
  assert.equal((await fetch(base + "agency/audience-readiness")).status, 403);
  assert.equal(
    (await fetch(base + "sync", { method: "POST", headers: { "x-sdm": "1" } }))
      .status,
    403,
  );
  assert.equal(
    (await fetch(base + "agency/report-exceptions/latest/a?check=x")).status,
    403,
  );
  for (const path of ["latest", month + "?client=a"]) {
    const response = await fetch(base + "agency/analytics/" + path);
    assert.equal(response.status, 403);
    assert.doesNotMatch(await response.text(), /Studio a|review-guard/);
  }
  for (const action of ["approve", "reopen", "export"]) {
    const response = await fetch(base + "agency/reports/" + month + "/a", {
      method: "POST",
      headers: { "x-sdm": "1", "content-type": "application/json" },
      body: JSON.stringify({ action, revision: snapshot.review.revision }),
    });
    assert.equal(response.status, 403);
  }
});

test("agency-only decisions survive restart; scoped cookies, failed persistence and stale tabs cannot release reports", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-report-cycle-"));
  const local = join(dir, "private");
  mkdirSync(local);
  const grant = (token) => ({ token, expires: Date.now() + 3600000 });
  const db = seed(
    client("a", {
      link: grant("editor"),
      reviewerLink: grant("reviewer"),
      connectLink: grant("connect"),
    }),
    client("b"),
    client("dates", { posts: [post("Published", "")] }),
    client("renamed", { reportingHold: true }),
    client("profile", { profiles: [] }),
  );
  writeFileSync(join(local, "state.json"), JSON.stringify(db));
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  // A connected posting credential is not consent to a live analytics read.
  // Count mock fetches across both processes, including the export after restart.
  let providerCalls = 0;
  const start = async () => {
    api = await testApi(dir, { matching: true, traceProviders: true });
    api.child.on("message", (message) => {
      if (message === "mock-fetch") providerCalls++;
    });
    const base = "http://127.0.0.1:" + api.port + "/api/";
    const login = await fetch(base + "login", {
      method: "POST",
      headers: { "x-sdm": "1", "content-type": "application/json" },
      body: JSON.stringify({ password: "temporary-test" }),
    });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    return (route, body, headers) =>
      fetch(base + route, {
        headers: {
          cookie,
          "x-sdm": "1",
          "content-type": "application/json",
          ...headers,
        },
        method: body ? "POST" : "GET",
        body: JSON.stringify(body),
      });
  };
  let request = await start();
  assert.equal(
    (await (await request("clients")).json()).connected.zernio,
    true,
  );
  const latest = await (await request("agency/analytics/latest")).json();
  assert.equal(latest.rows.length, db.clients.length);
  const detail = "agency/analytics/" + month + "?client=a",
    endpoint = "agency/reports/" + month + "/a";
  const portfolioResponse = await (
    await request("agency/analytics/" + month)
  ).json();
  const exceptionPath = (id) =>
    "agency/report-exceptions/" +
    month +
    "/" +
    id +
    "?check=" +
    portfolioResponse.rows.find((row) => row.id === id).review.check;
  const exceptions = exceptionPath("dates");
  const resolved = await (await request(exceptions)).json();
  assert.equal(resolved.action, "dates");
  assert.equal(resolved.client.id, "dates");
  assert.doesNotMatch(
    JSON.stringify(resolved),
    /Studio b|reportReviews|review-guard/,
  );
  for (const id of ["renamed", "profile"]) {
    const target = await (await request(exceptionPath(id))).json();
    assert.equal(target.action, "settings");
    assert.deepEqual(Object.keys(target).sort(), [
      "action",
      "check",
      "id",
      "month",
    ]);
  }
  assert.equal(
    (await request(exceptions.replace("/dates?", "/b?"))).status,
    409,
  );
  assert.equal((await request(exceptions + "&check=x")).status, 400);
  const draft = await (await request(detail)).json();
  assert.equal(draft.review.state, "pending");
  const input = { action: "approve", revision: draft.review.revision };
  for (const headers of [
    { cookie: "" },
    { "x-client": "editor" },
    { "x-client": "reviewer" },
    { "x-client": "" },
    { "x-connection": "connect" },
  ]) {
    assert.equal(
      (await request("agency/analytics/latest", undefined, headers)).status,
      403,
    );
    assert.equal((await request(exceptions, undefined, headers)).status, 403);
    for (const action of ["approve", "reopen", "export"])
      assert.equal(
        (await request(endpoint, { ...input, action }, headers)).status,
        403,
      );
  }
  mkdirSync(join(local, "state.tmp"));
  assert.equal((await request(endpoint, input)).status, 500);
  assert.equal((await (await request(detail)).json()).review.state, "pending");
  rmSync(join(local, "state.tmp"), { recursive: true });
  const decisions = await Promise.all([
    request(endpoint, input),
    request(endpoint, input),
  ]);
  assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409]);
  await api.stop();
  request = await start();
  const current = await (await request(detail)).json();
  assert.equal(current.review.state, "approved");
  const exportBody = { action: "export", revision: current.review.revision };
  assert.equal(
    (await request(endpoint, exportBody, { "x-client": "editor" })).status,
    403,
  );
  const res = await request(endpoint, exportBody);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control"), /no-store/);
  const file = (await res.json()).document;
  assert.doesNotMatch(file, /editor|reviewer|Studio b|review-guard/);
  assert.doesNotMatch(file, forbidden);
  for (const header of [
    { "x-client": "reviewer" },
    { "x-client": "editor" },
    {},
  ])
    assert.doesNotMatch(
      await (await request("client/a", undefined, header)).text(),
      /reportReviews|approvedAt|review-guard/,
    );
  const reopened = await request(endpoint, {
    action: "reopen",
    revision: current.review.revision,
  });
  assert.equal(reopened.status, 200);
  assert.equal((await reopened.json()).review.state, "pending");
  await api.stop();
  api = null;
  assert.equal(providerCalls, 0, "Reporting must use saved evidence only.");
});
