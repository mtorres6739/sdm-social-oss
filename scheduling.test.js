import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testApi } from "./fixtures/isolated-api.mjs";
import { healthRef } from "./account-health.js";
import {
  schedulingQueue,
  schedulingDetail,
  schedulingPreview,
  saveScheduling,
  schedulingReceipt,
  timingHandoff,
} from "./scheduling.js";
import {
  timingRows,
  canRestoreTimes,
  suggestions,
  timingMatch,
  timingPost,
} from "./client/timing.js";
import { reviewMatches } from "./client/approval-queue.js";

test("a delayed timing save stays recoverable across mismatched receipts and stale workspace reads", () => {
  const record = {
    ref: "client",
    operation: "attempt",
    count: 4,
    revision: "issued",
  };
  const current = { ref: record.ref, context: "previewed" };
  const negative = { operation: record.operation, saved: false };
  const restore = (receipt, row = current, ms = 1000) =>
    canRestoreTimes(record, receipt, current, row, ms);
  for (const reply of [
    undefined,
    {},
    { ...negative, saved: 0 },
    { ...negative, operation: "other" },
    { ...record, saved: true, count: 3 },
    { ...record, saved: true, revision: "other" },
  ]) {
    assert.equal(restore(reply), false);
    assert.equal(reviewMatches(record, reply), false);
  }
  assert.equal(restore(negative, { ...current, context: "committed" }), false);
  assert.equal(restore(negative, { ...current, ref: "other" }), false);
  assert.equal(restore(negative, current, 0), false);
  assert.equal(restore(negative), true);
  const exact = { ...record, saved: true };
  assert.equal(reviewMatches(record, exact), true);
  record.confirmed = true;
  assert.equal(restore(negative), false);
});

const auth = { key: "test", session: "test-session", configured: true };
const now = new Date("2027-03-01T13:00Z");
const photo = "/media/cd6d9202-2092-49d8-9ed1-4df2d5f13f98.jpg";
const first = "2027-03-02T09:00",
  second = "2027-03-03T09:00",
  third = "2027-03-04T09:00";
function client(n = 1) {
  const id = "ws-" + n,
    profileId = "profile-" + n;
  const accounts = ["facebook", "instagram"].map((platform, i) => ({
    id: "destination-" + n + "-" + i,
    profileId,
    platform,
    displayName: "Blue page " + i,
    status: "connected",
  }));
  const post = (i) => ({
    id: "local-" + i,
    caption: "Test proposal " + i,
    revision: 1,
    media: [],
    status: "Approved",
    accounts: [accounts[0].id],
    when: "",
  });
  return {
    id,
    name: "Blue Studio " + n,
    workspace: id,
    zone: "America/New_York",
    accounts,
    profiles: [profileId],
    library: [],
    posts: [{ ...post(1), when: first }, post(2)],
  };
}
const setup = () => ({ clients: [client(), client(2)] });
const list = (db, time = now, access = auth) =>
  schedulingQueue(db, access, time).rows;
const row = (db, time = now, access = auth) =>
  list(db, time, access).find((r) => r.ref === healthRef(db.clients[0].id));
function detail(db, time = now, access = auth) {
  const { ref, context } = row(db, time, access);
  return schedulingDetail(db, access, ref, context, time);
}
function params(db, times = [first, second], time = now) {
  const {
    row: { ref, context },
    items,
  } = detail(db, time);
  return {
    ref,
    context,
    slots: times.map((when, i) => ({ key: items[i].key, when })),
  };
}
const plan = (db, times, time = now) =>
  schedulingPreview(db, auth, params(db, times, time), time);
function proof({ summary, ...fields }) {
  return { ...fields, confirm: true };
}
const save = (db, preview = plan(db), time = now) =>
  saveScheduling(db, auth, proof(preview), time);

test("100 clients: narrow portfolio, gaps count only future scheduled work; paused and uncertain sources do not qualify", () => {
  const db = { clients: Array.from({ length: 100 }, (_, i) => client(i + 1)) };
  db.clients.push(
    { ...client(101), agencyOnly: true },
    { ...client(102), demo: true },
  );
  const [a, b, c, d, e, f] = db.clients;
  a.posts.push({
    ...a.posts[0],
    id: "scheduled",
    status: "Scheduled",
    when: second,
  });
  b.posts.push({ ...b.posts[0], id: "invalid", status: "Scheduled", when: "" });
  c.matchState = "pending";
  d.name = d.id;
  e.posts[0].agencyOnly = true;
  f.posts[0].remote = true;
  const before = structuredClone(db),
    rows = list(db);
  assert.deepEqual(db, before);
  assert.equal(rows.length, 100);
  assert.doesNotMatch(
    JSON.stringify(rows),
    /Test proposal|local-|destination-|ws-|profile-|Blue page/,
  );
  assert.equal(timingRows(rows, "", "gap").length, 96);
  assert.equal(timingRows(rows, "", "paused").length, 2);
  assert.equal(timingRows(rows, "Blue Studio 100", "eligible").length, 1);
  assert.equal(timingRows(rows, "", "check").length, 1);
  assert.equal(rows.find((r) => r.name === a.name).upcoming, 1);
  assert.equal(rows.find((r) => r.name === e.name).approved, 1);
  assert.equal(rows.find((r) => r.name === f.name).flagged, 1);
  assert.ok(
    rows.filter((r) => r.paused).every((r) => !r.context && !r.approved),
  );
});
test("cross-profile archive and malformed destinations suppress confidence without revealing source records", () => {
  const db = setup(),
    [a, b] = db.clients;
  db.clients.push(client(3));
  const saved = plan(db);
  const archive = {
    ...client(9),
    agencyOnly: true,
    accounts: [a.accounts[0], b.accounts[0]],
    zone: "America/Phoenix",
  };
  db.clients.push(archive);
  for (const accounts of [
    [a.accounts[0].id, b.accounts[0].id],
    [null, b.accounts[0].id],
    [],
    "bad",
  ]) {
    archive.posts = [
      {
        id: "opaque-source",
        caption: "Never visible",
        accounts,
        status: "Scheduled",
        when: "2027-03-02T07:00",
        remote: true,
      },
    ];
    const rows = list(db);
    assert.equal(rows.filter((r) => r.uncertain).length, 2);
    assert.equal(rows.filter((r) => r.eligible).length, 1);
    const info = detail(db);
    assert.doesNotMatch(JSON.stringify(info), /Never visible|opaque-source/);
    assert.ok(info.days.every((d) => !d.suggest));
    assert.throws(() => save(db, saved), { status: 409 });
  }
});
test("suggestions preserve approved times and manual edits; no active dates or weekends; all sides of repeats flagged", () => {
  const db = setup(),
    c = db.clients[0];
  c.posts.push(
    {
      ...c.posts[0],
      id: "other",
      status: "Draft",
      when: second,
      caption: "  Ｔest proposal 1 ",
    },
    { ...c.posts[1], id: "different", caption: "TEST proposal 2" },
    { ...c.posts[0], id: "failed", status: "Failed", when: third },
  );
  const d = detail(db),
    keys = d.items.map((i) => i.key);
  assert.equal(d.row.repeats, 3);
  assert.equal(d.days.length, 30);
  assert.ok(
    d.days
      .filter((x) => x.suggest)
      .every((x) => !x.occupied && x.weekday > 0 && x.weekday < 6),
  );
  const slots = suggestions(d, keys);
  assert.deepEqual(
    slots.map((s) => s.when),
    [first, third, "2027-03-30T09:00"],
  );
  const manual = suggestions(d, keys, { [keys[2]]: third });
  assert.notEqual(manual[1].when, third);
  assert.equal(manual[2].when, third);
  assert.equal(suggestions(d, keys, { [keys[1]]: "" })[1].when, "");
  const preview = schedulingPreview(db, auth, { ...d.row, slots }, now);
  assert.equal(timingMatch(d, slots, preview), true);
  assert.equal(timingMatch(d, [...slots].reverse(), preview), false);
  assert.equal(preview.summary.items.filter((i) => i.repeat).length, 3);
});
test("collision checking uses original display numbers, unassigned bookings, overlapping accounts and proposed siblings", () => {
  const db = setup(),
    c = db.clients[0];
  c.posts.push({
    ...c.posts[0],
    id: "other",
    status: "Draft",
    accounts: [],
    when: second,
  });
  const input = params(db);
  const preview = (slots) =>
    schedulingPreview(db, auth, { ...input, slots }, now);
  assert.throws(() => preview([input.slots[1]]), {
    status: 422,
    message: /Post 2:/,
  });
  assert.throws(() => plan(db, [third, third]), { status: 422 });
  assert.throws(() => plan(db, [third, first]), { status: 422 });
  assert.throws(() => preview([input.slots[0], input.slots[0]]), {
    status: 400,
  });
  assert.throws(() => preview([]), { status: 400 });
  c.accounts[1].platform = "linkedin";
  c.posts[1].accounts = [c.accounts[1].id];
  assert.equal(plan(db, [first, first]).summary.items.length, 2);
  c.posts[2].accounts = ["unknown"];
  assert.throws(() => plan(db), { status: 422 });
  c.posts[2].when = first;
  assert.equal(detail(db).row.conflicts, 1);
  assert.throws(() => plan(db), { status: 422 });
});
test("clock boundaries: repeated and missing DST slots, minute cutoff, horizon and strictly unresolved schedules", () => {
  const db = setup(),
    c = db.clients[0];
  for (const slot of [
    "2027-03-14T02:15",
    "2027-03-01T08:01",
    "2027-03-31T09:00",
    "2027-02-30T09:00",
  ])
    assert.throws(() => plan(db, [slot]), { status: 422 });
  const autumn = new Date("2027-11-01T13:00Z");
  assert.throws(() => plan(db, ["2027-11-07T01:30"], autumn), { status: 422 });
  const held = {
    ...c.posts[0],
    status: "Partial",
    id: "past",
    when: "2025-11-02T01:30",
  };
  c.posts.push(held);
  assert.equal(row(db).eligible, 2);
  held.status = "Scheduled";
  assert.equal(row(db).eligible, 0);
  assert.equal(row(db).upcoming, null);
  held.status = "Failed";
  const near = plan(db, ["2027-03-01T08:03"]);
  assert.equal(near.expires, +now + 120000);
  assert.throws(() => save(db, near, new Date(+now + 120000)), { status: 409 });
  const next = save(db, near).next;
  assert.equal(row(next, new Date(+now + 120000)).state, "stale");
});
test("imported, insecure media, blocked wording, unknown destinations and out-of-window approvals never enter a plan", () => {
  const db = setup(),
    c = db.clients[0];
  for (const mask of [
    { remote: true },
    { localReview: true },
    { media: ["https://other.invalid/a"] },
    { media: [photo] },
    { caption: "[Edit]" },
    { caption: "" },
    { accounts: [] },
    { accounts: ["wrong"] },
    { when: "2027-04-02T09:00" },
    { revision: null },
  ]) {
    const copy = structuredClone(db);
    Object.assign(copy.clients[0].posts[0], mask);
    const d = detail(copy);
    assert.equal(
      d.items.some((i) => !i.eligible),
      true,
    );
    assert.doesNotMatch(JSON.stringify(d), /https:|\/media\//);
    assert.throws(() => plan(copy), { status: 409 });
  }
  c.library = [photo];
  c.posts[0].media = [photo];
  c.assetInfo = {
    [photo]: {
      type: "image",
      width: 800,
      height: 800,
      bytes: 1024,
      digest: "sample",
    },
  };
  const preview = plan(db);
  assert.deepEqual(preview.summary.items[0].media, [photo]);
  db.clients[1].library = [photo];
  assert.throws(() => save(db, preview), { status: 409 });
});
test("plan persistence is private, revision- and session-bound; all post data and coverage remain unchanged", () => {
  const db = setup(),
    before = structuredClone(db);
  const chosen = plan(db),
    body = proof(chosen);
  for (const patch of [
    { confirm: false },
    { action: "schedule" },
    { posts: [] },
    { grant: true },
  ])
    assert.throws(() => saveScheduling(db, auth, { ...body, ...patch }, now), {
      status: 400,
    });
  for (const patch of [
    { revision: "0".repeat(64) },
    { slots: [...body.slots].reverse() },
    { expires: body.expires - 1 },
    { slots: [{ ...body.slots[0], when: third }] },
  ])
    assert.throws(() => saveScheduling(db, auth, { ...body, ...patch }, now), {
      status: 409,
    });
  const other = { ...auth, session: "different" };
  assert.throws(() => saveScheduling(db, other, body, now), { status: 409 });
  assert.throws(() => save(db, chosen, new Date(chosen.expires)), {
    status: 409,
  });
  const { result, next } = save(db, chosen);
  assert.deepEqual(db, before);
  assert.equal(next.clients, db.clients);
  assert.equal(row(next).upcoming, 0);
  assert.equal(row(next).state, "current");
  assert.deepEqual(
    detail(next, now, { ...other, key: "restart" }).saved,
    chosen.summary.items,
  );
  assert.equal(schedulingReceipt(next, other, body.operation).saved, false);
  assert.ok(reviewMatches({ ...body, count: 2 }, result));
  assert.doesNotMatch(
    JSON.stringify(next.schedulingPlans),
    /Test proposal|local-|destination-|ws-/,
  );
  assert.throws(() => save(next, chosen), { status: 409 });
  const d = detail(next),
    entry = d.saved[1];
  const selection = timingHandoff(
    next,
    auth,
    d.row.ref,
    d.row.context,
    entry.key,
    now,
  );
  const staged = timingPost(entry, selection, next.clients[0]);
  assert.equal(staged.when, second);
  assert.equal(next.clients[0].posts[1].when, "");
  assert.deepEqual(next.clients, before.clients);
  assert.throws(() =>
    timingPost(entry, { ...selection, id: "local-1" }, next.clients[0]),
  );
});
test("changed evidence hides stale proposals and invalidates both preview and editor handoff, including effective grant expiration", () => {
  const db = setup(),
    c = db.clients[0];
  c.reviewerLink = { token: "review1", expires: +now + 60000 };
  const preview = plan(db),
    next = save(db, preview).next;
  const { row: r, saved } = detail(next);
  for (const [index, change] of [
    (a) => (a.posts[1].caption += "!"),
    (a) => a.posts[0].revision++,
    (a) => (a.accounts[0].displayName = "Another"),
    (a) => (a.reviewerLink.token = "rotated"),
    (a) => (a.zone = "America/Phoenix"),
    (a) =>
      a.posts.push({
        ...a.posts[0],
        id: "new",
        when: third,
        status: "Scheduled",
      }),
  ].entries()) {
    const copy = structuredClone(db);
    change(copy.clients[0]);
    assert.throws(() => save(copy, preview), { status: 409 });
    const changed = { ...next, clients: copy.clients };
    const fresh = detail(changed);
    // An edited approval, or a new matching caption, only invalidates
    // that slot. Shared grant, account and zone changes still block both.
    if ([0, 1, 5].includes(index)) {
      const lost = index === 0 ? 1 : 0,
        keep = 1 - lost;
      assert.equal(fresh.row.state, "partial");
      assert.deepEqual(fresh.saved, [saved[keep]]);
      assert.throws(
        () =>
          timingHandoff(
            changed,
            auth,
            r.ref,
            fresh.row.context,
            saved[lost].key,
            now,
          ),
        { status: 409 },
      );
      assert.equal(
        timingHandoff(
          changed,
          auth,
          r.ref,
          fresh.row.context,
          saved[keep].key,
          now,
        ).key,
        saved[keep].key,
      );
    } else {
      assert.equal(fresh.saved, null);
      assert.equal(fresh.row.state, "stale");
    }
    assert.throws(
      () => timingHandoff(changed, auth, r.ref, r.context, saved[0].key, now),
      { status: 409 },
    );
  }
  assert.equal(row(next, new Date(+now + 60000)).state, "stale");
  assert.equal(
    row(next, new Date(+now + 60000), { ...auth, key: "restart" }).state,
    "stale",
  );
});
test("confirmation signs omitted counts and rejects competing plan replacements", () => {
  const db = setup(),
    c = db.clients[0];
  c.posts = Array.from({ length: 13 }, (_, i) => ({
    ...c.posts[1],
    id: "planned-" + i,
    caption: "Option " + i,
  }));
  const d = detail(db),
    slots = suggestions(
      d,
      d.items.map((i) => i.key),
    );
  assert.throws(() => schedulingPreview(db, auth, { ...d.row, slots }, now), {
    status: 400,
  });
  const all = schedulingPreview(
    db,
    auth,
    { ...d.row, slots: slots.slice(0, 12) },
    now,
  );
  const { next } = save(db, all);
  const one = plan(next, [first]),
    two = plan(next, [third]);
  assert.deepEqual([one.summary.replacing, one.summary.removed], [12, 11]);
  const latest = save(next, one).next;
  assert.throws(() => save(latest, two), { status: 409 });
  assert.equal(detail(latest).saved.length, 1);
  assert.equal(latest.schedulingPlans.length, 1);
});

test("isolated scheduling API: grant exclusions, rollback, concurrent private saves, exact session receipts, restart and read-only editor handoff, no providers", async (t) => {
  const path = "/api/agency/scheduling",
    dir = mkdtempSync(join(tmpdir(), "sdm-timing-"));
  let api,
    cookie = "",
    calls = 0;
  t.after(async () => {
    if (api) await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = setup(),
    [a, b] = db.clients;
  for (const c of db.clients) {
    c.zone = "UTC";
    c.posts[0].when = "";
  }
  const proposed =
    new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10) + "T13:00";
  a.reviewerLink = { token: "reviewer", expires: Date.now() + 3600000 };
  a.link = { token: "editor", expires: Date.now() + 3600000 };
  mkdirSync(join(dir, "private"));
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(db));
  function call(url, body, scope = {}) {
    return fetch("http://127.0.0.1:" + api.port + url, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "x-sdm": "1",
        "content-type": "application/json",
        ...scope,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async function start(localPreview = false) {
    api = await testApi(dir, { traceProviders: true, localPreview });
    api.child.on("message", (m) => {
      if (m === "mock-fetch") calls++;
    });
    if (!localPreview)
      cookie = (
        await call("/api/login", { password: "temporary-test" })
      ).headers
        .get("set-cookie")
        .split(";")[0];
  }
  const stop = async () => {
    await api.stop();
    api = null;
    cookie = "";
  };
  await start(true);
  assert.equal((await call(path)).status, 403);
  assert.equal((await call(path, { confirm: true })).status, 403);
  await stop();
  await start();
  const clientPath = "/api/client/" + a.id;
  const workspace = async () => await (await call(clientPath)).json();
  const original = await workspace();
  const getDetail = async () => {
    const response = await call(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const { rows } = await response.json(),
      r = rows.find((x) => x.name === a.name);
    return (await call(path + "/" + r.ref + "?context=" + r.context)).json();
  };
  const { row: r, items } = await getDetail(),
    key = items[0].key;
  const base = path + "/" + r.ref;
  const previewPath =
    base +
    "/preview?context=" +
    r.context +
    "&slots=" +
    encodeURIComponent(key + "@" + proposed);
  const preview = await (await call(previewPath)).json();
  assert.equal(preview.summary.items.length, 1);
  const input = proof(preview),
    receipt = path + "/receipt/" + preview.operation;
  for (const scope of [
    { "x-client": "reviewer" },
    { "x-client": "editor" },
    { "x-connection": "unknown" },
    { cookie: "" },
  ]) {
    for (const url of [
      path,
      base + "?context=" + r.context,
      previewPath,
      receipt,
      clientPath + "?timing=" + r.context,
    ])
      assert.equal((await call(url, null, scope)).status, 403);
    assert.equal((await call(path, input, scope)).status, 403);
  }
  assert.equal(
    (await call(clientPath + "?timing=" + r.context + "&item=" + key)).status,
    409,
  );
  assert.equal(
    (await call(path, { ...input, action: "schedule" })).status,
    400,
  );
  const tmp = join(dir, "private/state.tmp");
  mkdirSync(tmp);
  assert.equal((await call(path, input)).status, 500);
  assert.deepEqual(await (await call(receipt)).json(), {
    operation: preview.operation,
    saved: false,
  });
  assert.equal((await getDetail()).row.state, "none");
  rmSync(tmp, { recursive: true });
  const replies = await Promise.all([call(path, input), call(path, input)]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const result = await (await call(receipt)).json();
  assert.deepEqual(result, await replies.find((r) => r.ok).json());
  assert.ok(reviewMatches({ ...input, count: 1 }, result));
  assert.deepEqual(await workspace(), original);
  const saved = await getDetail();
  assert.equal(saved.row.state, "current");
  assert.equal(saved.row.upcoming, 0);
  assert.equal(saved.saved[0].proposed, proposed);
  const handoff = "?timing=" + saved.row.context + "&item=" + key;
  assert.equal((await call("/api/client/" + b.id + handoff)).status, 409);
  const { selection, client } = await (await call(clientPath + handoff)).json();
  assert.equal(timingPost(saved.saved[0], selection, client).when, proposed);
  assert.deepEqual(client, original);
  for (const token of ["reviewer", "editor"]) {
    const visible = await call(clientPath, null, { "x-client": token });
    assert.equal(visible.status, 200);
    const text = await visible.text();
    assert.doesNotMatch(
      text,
      /schedulingPlans|timingReceipts|proposed|private timing/,
    );
    assert.equal(text.includes(proposed), false);
  }
  await stop();
  await start();
  const reopened = await getDetail();
  assert.equal(reopened.row.state, "current");
  assert.deepEqual(reopened.saved, saved.saved);
  assert.notEqual(reopened.row.context, saved.row.context);
  assert.equal((await call(clientPath + handoff)).status, 409);
  assert.equal((await (await call(receipt)).json()).saved, false);
  assert.deepEqual(await workspace(), original);
  assert.equal(calls, 0);
});
