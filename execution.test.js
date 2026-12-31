import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testApi } from "./fixtures/isolated-api.mjs";
import { healthRef } from "./account-health.js";
import {
  schedulingDetail,
  schedulingPreview,
  saveScheduling,
  timingWork,
  timingHandoff,
} from "./scheduling.js";
import { executionQueue, preflight, executionHandoff } from "./execution.js";
import {
  workList,
  workTotals,
  timeLeft,
  samePreflight,
} from "./client/execution.js";
import { timingPost } from "./client/timing.js";

const auth = { key: "execution-test", session: "one", configured: true };
const now = new Date("2027-03-01T13:00:00Z");
const early = "2027-03-01T09:30",
  late = "2027-03-02T10:15";
const local = "/media/8c848696-e074-42ad-bcc4-bed49616cd33.jpg";
function client(i) {
  const id = "workspace-" + i,
    profileId = "profile-" + i;
  const accounts = ["facebook", "instagram"].map((platform, k) => ({
    id: "destination-" + i + "-" + k,
    profileId,
    platform,
    displayName: "Example " + k,
    status: "connected",
  }));
  const post = (id, when) => ({
    id,
    caption: "Studio news " + id,
    revision: 2,
    status: "Approved",
    media: [],
    when,
    accounts: [accounts[0].id],
  });
  return {
    id,
    workspace: id,
    name: "Studio " + i,
    zone: "America/New_York",
    profiles: [profileId],
    accounts,
    library: [i === 1 ? local : "test-library-" + i],
    posts: [post("a", early), post("b", "")],
  };
}
const setup = (n = 2) => ({
  clients: Array.from({ length: n }, (_, i) => client(i + 1)),
});
const row = (db, time = now, who = auth) =>
  executionQueue(db, who, time).rows.find(
    (x) => x.ref === healthRef(db.clients[0].id),
  );
function withPlan(db, times = [early, late], time = now) {
  const { ref, context } = row(db, time);
  const { items } = schedulingDetail(db, auth, ref, context, time);
  const slots = times.map((when, i) => ({ key: items[i].key, when }));
  const { summary, ...input } = schedulingPreview(
    db,
    auth,
    { ref, context, slots },
    time,
  );
  return saveScheduling(db, auth, { ...input, confirm: true }, time).next;
}
function inspect(db, n = 0, time = now, who = auth) {
  const r = row(db, time, who),
    task = r.tasks[n];
  const result = preflight(db, who, r.ref, r.context, task.key, time);
  assert.ok(samePreflight(r, task, result));
  return result;
}
function request(result) {
  return {
    execution: result.context,
    item: result.item.key,
    expires: String(result.expires),
    proof: result.proof,
  };
}
const stale = { status: 409 };
test("100 clients: order by instants across zones, isolate holds and count each approved post once", () => {
  const db = setup(100);
  const [a, b, c, d] = db.clients;
  a.posts[0].when = "2027-03-01T10:15";
  b.zone = "America/Los_Angeles";
  c.posts[0].when = "2027-03-01T08:30";
  d.matchState = "pending";
  db.clients.push(
    { ...client(101), demo: true },
    { ...client(102), agencyOnly: true },
  );
  const before = structuredClone(db),
    data = executionQueue(db, auth, now);
  assert.equal(data.rows.length, 100);
  assert.doesNotMatch(
    JSON.stringify(data),
    /Studio news|destination-|workspace-|profile-|test-library|media\//,
  );
  const { rows, counts, checks } = workList(data, "", "all");
  assert.equal(checks, 1);
  assert.equal(counts.all, 198);
  assert.equal(counts.ready, 99);
  assert.equal(counts.exception, 99);
  assert.equal(rows[0].row.name, c.name);
  assert.ok(
    rows.findIndex((j) => j.row.name === a.name) <
      rows.findIndex((j) => j.row.name === b.name),
  );
  assert.equal(workList(data, "studio 100", "ready").rows.length, 1);
  assert.equal(workTotals(data.rows).included, 99);
  assert.deepEqual(db, before);
});
test("24 hours includes the exact boundary, then exceptions, known gaps and clients with coverage", () => {
  const checkedAt = +now,
    at = (delta) => checkedAt + delta;
  const job = (name, kind, instant, upcoming) => ({
    name,
    upcoming,
    today: {},
    tasks: [{ kind, at: instant, number: 1 }],
  });
  const rows = [
    job("Covered", "ready", at(86400001), 1),
    job("Gap", "ready", at(90000000), 0),
    job("Boundary", "ready", at(86400000), 1),
    job("Blocked", "exception", null, 0),
    job("Later", "later", at(40 * 86400000), 0),
    job("Urgent", "exception", at(86400000), 0),
  ];
  const ordered = workList({ rows, checkedAt }, "", "all").rows;
  assert.deepEqual(
    ordered.map((j) => j.row.name),
    ["Urgent", "Boundary", "Blocked", "Gap", "Covered", "Later"],
  );
});

test("ordered plan survives serialization but reordering entries or changing the evidence retires the plan", () => {
  const next = withPlan(setup());
  const copy = JSON.parse(JSON.stringify(next));
  assert.equal(row(copy).retired, 0);
  for (const change of [
    (p) => p.slots.reverse(),
    (p) => p.evidence.reverse(),
    (p) => {
      p.evidence[1] = "0".repeat(64);
    },
    (p) => {
      p.slots[1].when = "2027-03-02T10:30";
    },
    (p) => {
      p.scope = "0".repeat(64);
    },
  ]) {
    const altered = structuredClone(copy);
    change(altered.schedulingPlans[0]);
    const result = row(altered);
    assert.equal(result.retired, 2);
    assert.equal(result.today.planned, 0);
    assert.ok(result.tasks.every((t) => t.stale && t.kind === "exception"));
  }
  // A new booking affects only one entry, without implying any post was moved.
  const c = copy.clients[0];
  c.posts.push({
    ...c.posts[1],
    id: "booking",
    when: late,
    status: "Scheduled",
    caption: "New booking",
  });
  assert.equal(row(copy).retired, 1);
  assert.deepEqual(
    row(copy).tasks.map((t) => t.kind),
    ["ready", "exception"],
  );
});

test("daily counts are local planned-date snapshots; no attribution from archive or uncertain records", () => {
  const db = setup();
  const [c, b] = db.clients;
  b.zone = "Pacific/Kiritimati";
  const add = (id, status, when, extra) =>
    c.posts.push({ ...c.posts[0], id, status, when, caption: id, ...extra });
  add("scheduled", "Scheduled", "2027-03-01T11:00");
  add("published", "Published", "2027-03-01T07:00");
  add("yesterday", "Published", "2027-02-28T21:00");
  add("archive", "Published", early, { agencyOnly: true });
  const next = withPlan(db, [early, "2027-03-01T17:00"]);
  const data = executionQueue(next, auth, now),
    r = row(next);
  assert.deepEqual(r.today, {
    approved: 1,
    planned: 2,
    scheduled: 1,
    published: 1,
  });
  assert.equal(r.upcoming, 1);
  assert.equal(data.rows.find((x) => x.name === b.name).day, "2027-03-02");
  assert.deepEqual(workTotals(data.rows), { ...r.today, included: 2 });
  add("unclear", "Scheduled", "");
  assert.equal(row(next).today, null);
  assert.equal(workTotals([row(next)]).included, 0);
  assert.ok(row(next).tasks.every((t) => t.kind === "exception"));
});
test("fall-back date counts published status but cannot supply an approved instant; replanning preserves original evidence", () => {
  const db = setup(),
    c = db.clients[0],
    ambiguous = "2025-11-02T01:30";
  c.posts[0].when = ambiguous;
  c.posts.push({
    ...c.posts[1],
    status: "Published",
    id: "published",
    when: "2027-11-07T01:30",
    caption: "Saved as published",
  });
  const fall = new Date("2027-11-07T12:00Z");
  assert.equal(row(db, fall).today.published, 1);
  assert.equal(inspect(db).item.actionable, false);
  const next = withPlan(db);
  const result = inspect(next);
  assert.equal(result.item.kind, "reapprove");
  assert.equal(result.item.invalidOriginal, true);
  assert.equal(result.item.when, ambiguous);
  const selection = executionHandoff(
    next,
    auth,
    result.ref,
    request(result),
    now,
  );
  assert.equal(timingPost(result.item, selection, c).when, early);
  assert.equal(c.posts[0].when, ambiguous);
  c.posts[0].revision++;
  assert.throws(
    () => executionHandoff(next, auth, result.ref, request(result), now),
    stale,
  );
});
test("preflight differentiates exact approved and proposed times, ordered channels and owned photos, with no writes", () => {
  const db = setup(),
    c = db.clients[0];
  c.posts[0].accounts = c.accounts.map((a) => a.id).reverse();
  c.posts[0].media = [local];
  c.assetInfo = {
    [local]: {
      type: "image",
      width: 800,
      height: 800,
      bytes: 1024,
      digest: "stored",
    },
  };
  assert.equal(
    row(db).tasks[0].kind,
    "exception",
    "one caption cannot target two networks",
  );
  c.accounts[1].platform = "facebook";
  const next = withPlan(db),
    before = structuredClone(next);
  const r = row(next),
    ready = inspect(next),
    changed = inspect(next, 1);
  assert.deepEqual(
    r.tasks.map((t) => t.kind),
    ["ready", "reapprove"],
  );
  assert.equal(ready.item.utc, "2027-03-01T14:30:00.000Z");
  assert.equal(ready.item.offset, "-05:00");
  assert.deepEqual(ready.item.channels, [
    "facebook · Example 1",
    "facebook · Example 0",
  ]);
  assert.deepEqual(ready.item.media, [local]);
  assert.equal(ready.item.destinations, 2);
  assert.equal(ready.item.otherPlans, 1);
  assert.equal(changed.item.when, "");
  assert.equal(changed.item.proposed, late);
  assert.equal(ready.expires, +now + 300000);
  for (const result of [ready, changed]) {
    const selection = executionHandoff(next, auth, r.ref, request(result), now);
    const staged = timingPost(result.item, selection, c),
      p = c.posts.find((p) => p.id === selection.id);
    assert.equal(staged.when, result.item.proposed);
    assert.equal(staged.when !== p.when, result.item.changed);
  }
  assert.deepEqual(next, before);
});
test("disconnected, imported, unsafe media, blocked copy, unknown bookings and out-of-window posts never authorize editor preflight", () => {
  for (const change of [
    (c) => (c.accounts[0].status = "Reconnect"),
    (c) => (c.posts[0].remote = true),
    (c) => (c.posts[0].media = ["https://invalid.example/unknown.jpg"]),
    (c) => (c.avoidPhrases = "Studio news"),
    (c) => (c.posts[0].caption = "[Finish]"),
    (c) => (c.posts[0].revision = null),
    (c) => (c.posts[0].accounts = []),
    (c) => (c.posts[0].when = "2027-04-01T10:00"),
    (c) =>
      c.posts.push({
        ...c.posts[0],
        id: "draft",
        status: "Draft",
        accounts: [],
      }),
  ]) {
    const db = setup();
    change(db.clients[0]);
    const pf = inspect(db);
    assert.ok(["exception", "later"].includes(pf.item.kind));
    assert.equal(pf.item.actionable, false);
    assert.doesNotMatch(JSON.stringify(pf), /invalid\.example/);
    assert.throws(
      () => executionHandoff(db, auth, pf.ref, request(pf), now),
      stale,
    );
  }
  const db = setup(),
    offline = { ...auth, configured: false };
  const pf = inspect(db, 0, now, offline);
  assert.equal(pf.item.kind, "exception");
  assert.throws(
    () => executionHandoff(db, offline, pf.ref, request(pf), now),
    stale,
  );
});
test("integrity holds isolate malformed legacy and v2 plans, including duplicate workspace entries", () => {
  const db = withPlan(setup()),
    plan = db.schedulingPlans[0];
  for (const mutation of [
    { slots: {} },
    { slots: [] },
    { slots: [null] },
    { slots: [plan.slots[0], plan.slots[0]] },
    { slots: undefined },
    { evidence: [null] },
    { version: 3 },
    { scope: "" },
  ]) {
    const copy = { ...db, schedulingPlans: [{ ...plan, ...mutation }] };
    const data = executionQueue(copy, auth, now);
    assert.equal(row(copy).paused, true);
    assert.equal(
      data.rows.filter((x) => x.tasks?.[0].kind === "ready").length,
      1,
    );
    assert.equal(row(copy).context, undefined);
  }
  assert.equal(row({ ...db, schedulingPlans: [plan, plan] }).paused, true);
  assert.equal(
    row({
      ...db,
      schedulingPlans: [
        {
          ref: plan.ref,
          operation: plan.operation,
          fingerprint: "1".repeat(64),
          slots: [null],
        },
      ],
    }).paused,
    true,
  );
});
test("legacy plans retain whole-workspace checks; v2 retains only independent proposals, never infers a published replacement", () => {
  const db = withPlan(setup()),
    plan = db.schedulingPlans[0],
    c = db.clients[0];
  const fingerprint = timingWork(db, auth, now).entries[0].fingerprint;
  const legacy = {
    ...db,
    schedulingPlans: [
      {
        ref: plan.ref,
        operation: plan.operation,
        slots: plan.slots,
        fingerprint,
      },
    ],
  };
  const old = inspect(db, 1);
  assert.equal(row(legacy).retired, 0);
  c.posts[0].id = "replacement";
  c.posts[0].status = "Draft";
  c.posts[0].revision++;
  const r = row(db);
  assert.equal(r.retired, 1);
  assert.equal(r.tasks.length, 1);
  assert.equal(r.tasks[0].kind, "reapprove");
  assert.equal(r.today.published, 0);
  assert.equal(r.today.scheduled, 0);
  assert.equal(row(legacy).retired, 2);
  assert.equal(row(legacy).tasks[0].kind, "exception");
  assert.throws(
    () => executionHandoff(db, auth, r.ref, request(old), now),
    stale,
  );
  const fresh = inspect(db);
  assert.equal(executionHandoff(db, auth, r.ref, request(fresh), now).id, "b");
  c.posts[0].when = late;
  assert.equal(row(db).retired, 2);
  assert.throws(
    () => timingHandoff(db, auth, r.ref, r.context, plan.slots[1].key, now),
    stale,
  );
});
test("session, replacement plan, connection expiry, approach to one minute and exact preflight proof guard handoff", () => {
  const db = setup(),
    c = db.clients[0];
  c.connectLink = { token: "grant", expires: +now + 90000 };
  const next = withPlan(db),
    p = inspect(next);
  assert.equal(p.expires, c.connectLink.expires);
  assert.equal(row(next, new Date(p.expires)).retired, 2);
  const q = request(p);
  for (const patch of [
    { item: next.schedulingPlans[0].slots[1].key },
    { proof: "f".repeat(64) },
    { expires: String(+q.expires + 1) },
  ])
    assert.throws(
      () => executionHandoff(next, auth, p.ref, { ...q, ...patch }, now),
      stale,
    );
  assert.throws(
    () => executionHandoff(next, auth, p.ref, q, new Date(p.expires)),
    stale,
  );
  assert.throws(
    () =>
      executionHandoff(next, { ...auth, session: "different" }, p.ref, q, now),
    stale,
  );
  assert.throws(
    () => executionHandoff(withPlan(next), auth, p.ref, q, now),
    stale,
  );
  assert.equal(timeLeft({ ...p, start: 20000 }, 21000), 89000);
  c.posts[0].when = "2027-03-01T08:02";
  const cutoff = inspect(db);
  assert.equal(cutoff.expires, +now + 60000);
  assert.equal(row(db, new Date(cutoff.expires)).tasks[0].kind, "exception");
  assert.throws(
    () =>
      executionHandoff(
        db,
        auth,
        p.ref,
        request(cutoff),
        new Date(cutoff.expires),
      ),
    stale,
  );
});
test("execution API is agency-only, fresh, read-only and provider-free across queue, preflight and handoff", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "execution-"));
  let api,
    calls = 0,
    cookie = "";
  t.after(async () => {
    if (api) await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = setup(),
    [a, b] = db.clients;
  for (const c of db.clients) {
    c.zone = "UTC";
    c.posts[0].when = new Date(Date.now() + 86400000)
      .toISOString()
      .slice(0, 16);
  }
  for (const [prop, token] of [
    ["link", "editor"],
    ["reviewerLink", "reviewer"],
    ["connectLink", "connect"],
  ])
    a[prop] = { token, expires: Date.now() + 3600000 };
  const file = join(dir, "private/state.json");
  mkdirSync(join(dir, "private"));
  writeFileSync(file, JSON.stringify(db));
  api = await testApi(dir, { traceProviders: true, matching: true });
  api.child.on("message", (m) => {
    if (m === "mock-fetch") calls++;
  });
  const call = (url, scope = {}, body) =>
    fetch("http://127.0.0.1:" + api.port + url, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "x-sdm": "1",
        "content-type": "application/json",
        ...scope,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  cookie = (
    await call("/api/login", {}, { password: "temporary-test" })
  ).headers
    .get("set-cookie")
    .split(";")[0];
  const before = readFileSync(file, "utf8");
  const path = "/api/agency/execution",
    clientPath = "/api/client/" + a.id;
  // The immutable seed is not the persistence target. Watch the real
  // synthetic snapshot and staging paths, and compare in-memory views.
  const view = async () => {
    const res = await call(clientPath);
    assert.equal(res.status, 200);
    return res.json();
  };
  const baseline = await view();
  const assertReadOnly = async () => {
    assert.deepEqual(await view(), baseline);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(existsSync(join(dir, "private/state.json.gz")), false);
    assert.equal(existsSync(join(dir, "private/state.tmp")), false);
  };
  await assertReadOnly();
  const response = await call(path);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const r = (await response.json()).rows.find((r) => r.name === a.name);
  await assertReadOnly();
  const pfPath =
    path +
    "/" +
    r.ref +
    "/preflight?context=" +
    r.context +
    "&item=" +
    r.tasks[0].key;
  const pf = await (await call(pfPath)).json();
  assert.equal(pf.item.kind, "ready");
  await assertReadOnly();
  const params = "?" + new URLSearchParams(request(pf));
  const handoff = clientPath + params;
  for (const scope of [
    { cookie: "" },
    { "x-client": "editor" },
    { "x-client": "reviewer" },
    { "x-connection": "connect" },
  ]) {
    for (const url of [path, pfPath, handoff])
      assert.equal((await call(url, scope)).status, 403);
  }
  assert.equal((await call("/api/client/" + b.id + params)).status, 409);
  await assertReadOnly();
  const opened = await (await call(handoff)).json();
  assert.equal(
    timingPost(pf.item, opened.selection, opened.client).when,
    a.posts[0].when,
  );
  assert.deepEqual(opened.client, baseline);
  await assertReadOnly();
  assert.ok(!(await call(path, {}, { confirm: true })).ok);
  await assertReadOnly();
  await api.stop();
  api = null;
  assert.equal(calls, 0);
});
