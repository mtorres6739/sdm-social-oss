import test from "node:test";
import assert from "node:assert/strict";
import { clientBrief, briefIntent, readBriefAction } from "./client/brief.js";
import { analyticsSnapshot } from "./client/analytics.js";
import { approvedGap } from "./client/summary.js";
import { reportDocument } from "./client/report-file.js";
import { freshQueueAction, queueDestination } from "./client/dashboard.js";

const now = new Date("2027-03-01T08:00:00Z");
const sync = "2027-03-01T07:10:00Z";
const post = (status, when = "", extra = {}) => ({
  id: "shared-post",
  status,
  caption: "secret copy",
  accounts: ["a"],
  when,
  ...extra,
});
const client = (posts = [], extra = {}) => ({
  id: "one",
  name: "Sunbeam",
  matchState: "confirmed",
  zone: "America/Phoenix",
  profiles: ["profile-private"],
  accounts: [{ platform: "instagram", status: "connected", id: "a" }],
  posts,
  ...extra,
});
const db = (c) => ({ clients: [c], postsSyncedAt: sync });
const briefFor = (c, horizon = "7", time = now) =>
  clientBrief(db(c), c.id, horizon, time);
const keys = (b) => b.items.map((i) => i.intent.key);

test("one explicit ID: colliding names and post IDs never mix, archives stay hidden and nothing is stored", () => {
  const c = client([
    post("Partial"),
    post("Failed", "", { agencyOnly: true }),
    post("Failed", "", { remote: true, accounts: ["lost"] }),
  ]);
  const others = Array.from({ length: 99 }, (_, i) =>
    client([post("Failed", "", { caption: "foreign sentinel" })], {
      id: "two" + i,
      profiles: ["p" + i],
    }),
  );
  const data = { clients: [c, ...others], postsSyncedAt: sync };
  const before = structuredClone(data);
  const b = clientBrief(data, "one", "14", now);
  assert.match(b.label, /Workspace 1$/);
  assert.deepEqual(keys(b), ["issues", "empty"]);
  assert.match(b.items[0].evidence, /1 partial/);
  assert.doesNotMatch(
    JSON.stringify(b),
    /\d+ failed|secret copy|foreign sentinel|shared-post|profile-private/i,
  );
  const report = analyticsSnapshot(data, "2027-02", "one", now);
  assert.ok(!JSON.stringify(report).includes(b.items[0].title));
  assert.ok(!reportDocument(report).includes(b.items[0].title));
  assert.deepEqual(data, before);
  for (const id of [undefined, null, "", "missing", ["one"]])
    assert.throws(() => clientBrief(data, id, "14", now), { status: 404 });
  for (const days of ["", null, 7, ["7"], "07", "31"])
    assert.throws(() => clientBrief(data, c.id, days, now), { status: 400 });
  for (const x of [{ agencyOnly: true }, { demo: true }])
    assert.throws(() => briefFor({ ...c, ...x }), { status: 404 });
  assert.throws(
    () => clientBrief({ clients: [c, { ...c, demo: true }] }, "one", "7", now),
    { status: 404 },
  );
});

test("attribution holds replace all guidance and history with a verification step", () => {
  const c = client([post("Failed")]);
  for (const x of [
    { matchState: "review" },
    { matchState: "pending" },
    { matchState: "unassigned" },
    { reportingHold: true },
    { matchState: null, profiles: ["p", "q"] },
  ]) {
    const b = briefFor({ ...c, ...x });
    assert.equal(b.blocked, true);
    assert.deepEqual(Object.keys(b).sort(), [
      "blocked",
      "horizon",
      "id",
      "name",
      "reason",
    ]);
    assert.doesNotMatch(JSON.stringify(b), /failed|scheduled|published/i);
  }
  const unconfirmed = { ...c, matchState: null };
  assert.ok(
    clientBrief(
      { clients: [unconfirmed, { ...unconfirmed, id: "other" }] },
      "one",
      "7",
      now,
    ).blocked,
  );
});

test("recommendations cap at three, rank shared blockers and explain overlapping checks without revealing copy", () => {
  const c = client(
    [
      post("In review", "", { reviewRequestedAt: "2027-02-27T08:00:00Z" }),
      post("In review"),
      post("Changes requested"),
      post("Approved", "", { accounts: [] }),
      post("Approved", "2027-03-04T01:00", { caption: "Allowed" }),
      post("Partial"),
    ],
    { avoidPhrases: "secret" },
  );
  const b = briefFor(c);
  assert.deepEqual(keys(b), ["issues", "approved", "overdue"]);
  assert.match(
    b.items[1].evidence,
    /1 approved, not ready · 1 date issue · 1 destination issue · 1 copy restriction/,
  );
  assert.doesNotMatch(JSON.stringify(b), /secret/);
  assert.match(
    b.items[2].evidence,
    /oldest 48h · 1 unknown request time excluded/,
  );
  assert.equal(
    freshQueueAction(c, b.items[2].intent, now).filter,
    "Waiting 48h+",
  );
  const conflict = briefFor({ ...c, zone: "Missing/Clock" });
  assert.deepEqual(keys(conflict), ["issues", "check", "approved"]);
  assert.equal(conflict.coverage, null);
  assert.equal(conflict.history.available, false);
  assert.doesNotMatch(conflict.items[2].evidence, /date issue|not ready/);
  assert.match(
    conflict.items[2].evidence,
    /2 approved · 1 destination issue · 1 copy restriction/,
  );
  const approvals = briefFor(
    client(Array(3).fill(post("Approved", "2027-03-05T13:00")), {
      zone: "invalid",
    }),
  );
  assert.deepEqual(keys(approvals), ["check", "approved"]);
  assert.equal(approvals.items[1].evidence, "3 approved");
  const overlap = client(
    [
      post("Failed"),
      post("Approved", "2027-03-05T13:00"),
      post("In review", "", { reviewRequestedAt: "2027-02-26T08:00:00Z" }),
    ],
    { zone: "invalid" },
  );
  assert.deepEqual(keys(briefFor(overlap)), ["issues", "check", "overdue"]);
  assert.equal(
    approvedGap(overlap, overlap.posts[1], now.getTime()),
    "Check the client time zone",
  );
  overlap.posts[1].accounts = [];
  assert.deepEqual(keys(briefFor(overlap)), ["issues", "check", "approved"]);
});

test("only closed, synced months with attributable Published dates can be compared", () => {
  const c = client([
    ...Array(4).fill(post("Published", "2027-02-02T13:00")),
    ...Array(6).fill(post("Published", "2027-01-10T13:00")),
    post("Draft"),
    post("Published", "", { agencyOnly: true }),
  ]);
  const h = briefFor(c).history;
  assert.equal(h.label, "February 2027");
  assert.equal(h.published, 4);
  assert.equal(h.previous, 6);
  assert.match(h.detail, /Fewer/);
  assert.equal(
    briefFor({ ...c, zone: "America/Anchorage" }).history.label,
    "January 2027",
  );
  const unconfirmed = [
    ...[null, "2027-03-01T06:59:00Z", "2027-03-03T02:00:00Z"].map(
      (postsSyncedAt) =>
        clientBrief(
          { ...db(c), syncedAt: sync, postsSyncedAt },
          "one",
          "7",
          now,
        ),
    ),
    ...["", "2027-02-30T11:30"].map((when) =>
      briefFor({ ...c, posts: [...c.posts, post("Published", when)] }),
    ),
    briefFor({ ...c, profiles: [] }),
  ];
  for (const { history } of unconfirmed) {
    assert.equal(history.available, false);
    assert.equal(history.previous, undefined);
    assert.doesNotMatch(history.detail, /Fewer/);
  }
});

test("coverage counts local days, preserves uncertainty and prefers drafts over generating more", () => {
  const c = client([post("Draft"), post("Scheduled", "2027-03-08T00:00")]);
  const b = briefFor(c);
  assert.deepEqual(keys(b), ["drafts", "empty"]);
  assert.match(b.items[1].evidence, /2027-03-08/);
  assert.deepEqual(b.coverage, { days: 0, posts: 0 });
  const wider = briefFor(c, "14");
  assert.deepEqual(keys(wider), ["drafts", "ending"]);
  assert.equal(wider.items[1].intent.date, "2027-03-09");
  const action = freshQueueAction(c, wider.items[1].intent, now);
  assert.equal(action.modal, "month");
  assert.equal(queueDestination(action, true).modal, "");
  const unknown = briefFor(
    client([post("Scheduled", "2027-03-14T02:30")], {
      zone: "America/New_York",
    }),
    "30",
  );
  assert.deepEqual(keys(unknown), ["check"]);
  assert.equal(unknown.coverage, null);
  const ongoing = client([
    post("Scheduled", "2027-03-02T10:00"),
    post("Scheduled", "2027-03-30T10:00"),
  ]);
  assert.deepEqual(keys(briefFor(ongoing)), []);
  ongoing.posts.push(post("In review"));
  assert.match(briefFor(ongoing).items[0].detail, /unknown/);
});

test("recompute evidence, not just the generic queue action, at navigation and after midnight", () => {
  const c = client([post("Draft")]);
  const brief = briefFor(c);
  const open = (client, updated = brief, index = 0, time = now) =>
    briefIntent(brief, { client, brief: updated }, index, time);
  assert.equal(open(c).key, "drafts");
  assert.equal(open(c, brief, 1).key, "empty");
  const more = client([...c.posts, post("Approved", "2027-03-03T16:00")]);
  assert.ok(freshQueueAction(more, brief.items[0].intent, now));
  assert.equal(open(more), null);
  assert.equal(open(more, briefFor(more)), null);
  for (const altered of [
    { id: "other" },
    { name: "Renamed" },
    { demo: true },
    { agencyOnly: true },
    { matchState: "review" },
    { reportingHold: true },
    { posts: [] },
    { posts: [...c.posts, post("Draft")] },
  ])
    assert.equal(open({ ...c, ...altered }), null);
  assert.equal(open(c, { ...brief, history: { available: false } }), null);
  assert.equal(open(c, brief, 0, new Date("2027-03-02T07:00:00Z")), null);
  assert.equal(open(null), null);
});

test("a newer roster invalidates pending action data, not an unchanged click or a late denial", async () => {
  let revision = 0;
  const c = client([post("Failed")]);
  const previous = briefFor(c);
  const unchanged = { brief: previous, client: c };
  const held = { brief: briefFor({ ...c, matchState: "review" }) };
  for (const next of [unchanged, held]) {
    const pending = Promise.withResolvers();
    let calls = 0;
    const result = readBriefAction(
      () => (++calls === 1 ? pending.promise : next),
      () => revision,
      () => true,
    );
    ++revision;
    pending.resolve(unchanged);
    const fresh = await result;
    assert.equal(calls, 2);
    assert.equal(
      briefIntent(previous, fresh, 0, now)?.key,
      next === held ? undefined : "issues",
    );
  }
  let attempts = 0;
  await assert.rejects(
    readBriefAction(
      () => {
        attempts++;
        revision++;
        return unchanged;
      },
      () => revision,
      () => true,
    ),
    /dashboard refreshed/,
  );
  assert.equal(attempts, 2);
  assert.equal(
    await readBriefAction(
      () => unchanged,
      () => revision,
      () => false,
    ),
    null,
  );
  for (const status of [401, 403])
    await assert.rejects(
      readBriefAction(
        async () => {
          throw Object.assign(Error("Revoked"), { status });
        },
        () => revision,
        () => false,
      ),
      { status },
    );
});

test("offline agency reads use the same model, deny practice, and never return a held workspace", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => delete globalThis.document,
  );
  const c = client([post("Failed")]);
  const state = db(c);
  const path = "/api/agency/brief/one/7";
  const action = "/api/client/one?briefDays=7";
  for (const route of [path, action])
    await assert.rejects(
      portableRequest(route, null, { ...state, demo: true }),
      { status: 403 },
    );
  const b = await portableRequest(path, null, state);
  const result = await portableRequest(action, null, state);
  assert.deepEqual(result.brief, b);
  assert.equal(briefIntent(b, result, 0).key, "issues");
  assert.notEqual(result.client, c);
  c.matchState = "pending";
  const held = await portableRequest(action, null, state);
  assert.ok(held.brief.blocked);
  assert.equal(held.client, undefined);
});
