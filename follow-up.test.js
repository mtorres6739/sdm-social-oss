import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { followQueue, followDetail, checkFollow } from "./follow-up.js";
import {
  dailyTotals,
  dailyRows,
  followMatch,
  progressMatch,
  followRequest,
  timeLeft,
} from "./client/follow.js";
import { testApi } from "./fixtures/isolated-api.mjs";
import { healthRef } from "./account-health.js";

test("late HTTP 200 role changes and denials remain authoritative after timeout; matching late writes trigger only a read callback", async () => {
  const body = {
    ref: "one",
    kind: "approved",
    checked: true,
    revision: "checked",
  };
  for (const [url, result, revoked, refreshed] of [
    ["/api/clients", { agency: false }, 1, 0],
    ["/api/clients", { agency: true, readOnly: true }, 1, 0],
    ["/api/clients", { agency: true, preview: true }, 1, 0],
    ["/api/clients", { agency: true }, 0, 0],
    ["/daily", { status: 403 }, 1, 0],
    ["/daily", { status: 401 }, 1, 0],
    ["/daily", { ...body, kind: "other" }, 0, 0],
    ["/daily", body, 0, 1],
  ]) {
    let denied = 0,
      late = 0,
      calls = 0;
    const pending = Promise.withResolvers();
    const request = () => {
      calls++;
      return pending.promise;
    };
    await assert.rejects(
      followRequest(
        request,
        url,
        url === "/daily" ? body : undefined,
        () => denied++,
        () => late++,
        1,
      ),
      /timed out/,
    );
    if (result.status) pending.reject(result);
    else pending.resolve(result);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([denied, late, calls], [revoked, refreshed, 1]);
  }
});

const auth = { key: "fixture", session: "synthetic", configured: true };
const clock = new Date("2027-03-14T16:00:00Z");
const hour = 3600000;
function client(i = 1, now = clock) {
  const id = "studio-" + i,
    profileId = "profile-" + i,
    account = "account-" + i;
  function post(n, status, opts = {}) {
    return {
      id: "post-" + n,
      status,
      caption: "Private caption " + i + "-" + n,
      accounts: [account],
      media: [],
      revision: 3,
      when: "",
      ...opts,
    };
  }
  return {
    id,
    workspace: id,
    name: "Studio " + i,
    zone: "America/New_York",
    profiles: [profileId],
    library: [],
    accounts: [
      {
        id: account,
        profileId,
        status: "connected",
        platform: "facebook",
        displayName: "Example page",
      },
    ],
    reviewerLink: { token: "review" + i, expires: +now + 2 * 864e5 },
    link: { token: "editor" + i, expires: +now + 864e5 },
    posts: [
      post(1, "In review", {
        monthlyPlan: true,
        reviewRequestedAt: new Date(now - 48 * hour).toISOString(),
      }),
      post(2, "In review", {
        reviewRequestedAt: new Date(now - 47 * hour).toISOString(),
      }),
      post(3, "In review", { reviewRequestedAt: "2027-01-01" }),
      post(4, "Changes requested", { note: "Private feedback " + i }),
      post(5, "Draft", { note: "Old note" }),
      post(6, "Approved", { when: "2027-03-14T14:01" }),
      post(7, "Approved", {
        media: ["https://external.invalid/picture"],
        accounts: [],
        caption: "[edit]",
      }),
      post(8, "Changes requested", { agencyOnly: true, note: "Hidden" }),
      post(9, "In review", {
        remote: true,
        accounts: ["other"],
        reviewRequestedAt: "2026-10-01T00:00Z",
      }),
    ],
  };
}
const fixture = () => ({ clients: [client()] });
const queue = (db, date = clock, access = auth) =>
  followQueue(db, access, date);
function task(db, kind = "overdue", date = clock, access = auth) {
  const row = queue(db, date, access).rows[0];
  return row.tasks.find((t) => t.kind === kind);
}
function proof(db, kind = "overdue", date = clock, access = auth) {
  const { revision, checked } = task(db, kind, date, access);
  return {
    ref: healthRef(db.clients[0].id),
    kind,
    revision,
    checked: !checked,
  };
}
const detail = (db, kind = "overdue") =>
  followDetail(db, auth, proof(db, kind), clock);
const toggle = (db, kind = "overdue") =>
  checkFollow(db, auth, proof(db, kind), clock).next;
test("daily search and overlapping work across 100 clients: no mixed scopes or sensitive roster fields", () => {
  const db = { clients: Array.from({ length: 100 }, (_, n) => client(n + 1)) };
  db.clients.push(
    { ...client(101), demo: true },
    { ...client(102), agencyOnly: true },
  );
  db.clients[1].matchState = "pending";
  db.clients[2].posts[0].reviewRequestedAt = "2026-09-02T12:00:00Z";
  const before = structuredClone(db),
    q = queue(db);
  assert.deepEqual(db, before);
  assert.deepEqual(dailyTotals(q.rows), {
    clients: 99,
    remaining: 99,
    checked: 0,
    tasks: 297,
    flagged: 99,
  });
  assert.equal(q.paused.length, 1);
  assert.equal(q.paused[0].revision, undefined);
  assert.doesNotMatch(
    JSON.stringify(q),
    /Private|profile-|studio-|review\d|editor\d|post-|external.invalid|Old note|account-/,
  );
  assert.equal(dailyRows(q.rows, "", "remaining")[0].name, "Studio 3");
  assert.equal(dailyRows(q.rows, "  studio 100 ", "overdue").length, 1);
  assert.equal(dailyTotals(dailyRows(q.rows, "", "changes")).tasks, 99);
  assert.equal(dailyRows(q.rows, "", "checked").length, 0);
  assert.equal(q.refreshAt, +clock + hour);
});
test("detail is status-specific, reviewer-safe text has no links, old feedback is not outstanding and overlapping handoff problems count once", () => {
  const db = fixture();
  const overdue = detail(db),
    changes = detail(db, "changes"),
    approved = detail(db, "approved");
  assert.match(
    overdue.text,
    /Hi Studio 1 team, 3 posts.*1 has been waiting at least 48 hours/,
  );
  assert.doesNotMatch(overdue.text, /https|#client|review1|editor1|Private/);
  assert.equal(overdue.items.length, 1);
  assert.equal(overdue.task.reviewer, true);
  assert.equal(changes.items.length, 1);
  assert.equal(changes.items[0].note, "Private feedback 1");
  assert.doesNotMatch(
    JSON.stringify(changes),
    /Old note|Hidden|external.invalid|Private caption 1-1/,
  );
  assert.equal(approved.task.flagged, 1);
  assert.deepEqual(approved.items[0].reasons, []);
  assert.equal(approved.items[1].reasons.length, 3);
  assert.doesNotMatch(
    JSON.stringify(approved),
    /external.invalid|Private feedback|https/,
  );
  assert.equal(
    task(db, "approved", clock, { ...auth, configured: false }).flagged,
    2,
  );
  db.clients[0].reviewerLink = null;
  db.clients[0].name = "Studio https://example.invalid";
  assert.equal(detail(db).task.reviewer, false);
  assert.match(detail(db).text, /^Hi team,/);
});
test("checked work survives relogin and unrelated drafts, undo invalidates past proofs, and checks are not resolutions", () => {
  const db = fixture(),
    before = structuredClone(db),
    intent = proof(db);
  const a = toggle(db);
  assert.deepEqual(before, db);
  assert.equal(a.clients, db.clients);
  assert.doesNotMatch(
    JSON.stringify(a.followChecks),
    /Private|review1|editor1|studio-|session|caption|post-/,
  );
  assert.deepEqual(dailyTotals(queue(a).rows), {
    clients: 1,
    remaining: 1,
    checked: 1,
    tasks: 3,
    flagged: 1,
  });
  const other = { ...auth, key: "new runtime", session: "new login" };
  assert.ok(task(a, "overdue", clock, other).checked);
  assert.throws(() => checkFollow(db, other, intent, clock), { status: 409 });
  assert.throws(() => checkFollow(a, auth, intent, clock), { status: 409 });
  const b = toggle(a);
  assert.equal(task(b).checked, false);
  assert.throws(() => checkFollow(b, auth, intent, clock), { status: 409 });
  const c = toggle(toggle(a, "changes"), "approved");
  assert.equal(c.followChecks.length, 3);
  assert.equal(dailyTotals(queue(c).rows).remaining, 0);
  c.clients[0].posts[4].caption = "Another draft";
  assert.equal(dailyTotals(queue(c).rows).checked, 3);
  c.clients[0].posts[3].note = "Revised feedback";
  assert.equal(dailyTotals(queue(c).rows).checked, 2);
  assert.equal(task(c, "changes").checked, false);
  assert.equal(task(c, "approved").checked, true);
});
test("eligibility, reviewer access, sibling permissions and same-count replacements cannot reuse an old action", () => {
  const db = fixture(),
    intent = proof(db),
    a = toggle(db);
  for (const mutate of [
    (c) => (c.posts[0].id = "new"),
    (c) => c.posts[0].revision++,
    (c) => (c.posts[0].version = "v2"),
    (c) => (c.posts[1].caption = "Changed pending member"),
    (c) => (c.posts[1].reviewRequestedAt = "2026-01-01T00:00:00Z"),
    (c) => (c.reviewerLink.token = "rotated"),
    (c) => (c.reviewerLink.expires = +clock - 1),
    (c) => (c.accounts[0].status = "Reconnect"),
    (c) => (c.avoidPhrases = "Private caption"),
    (c) => (c.zone = "UTC"),
  ]) {
    const copy = structuredClone(a);
    mutate(copy.clients[0]);
    assert.equal(task(copy).checked, false);
    copy.followChecks = [];
    assert.throws(() => checkFollow(copy, auth, intent, clock), {
      status: 409,
    });
    assert.throws(() => followDetail(copy, auth, intent, clock), {
      status: 409,
    });
  }
  const blocked = fixture();
  blocked.clients[0].avoidPhrases = "caption 1-2";
  assert.equal(detail(blocked).task.blocked, 1);
  assert.equal(detail(blocked).text, undefined);
  blocked.clients[0].avoidPhrases = "";
  blocked.clients[0].accounts[0].status = "Reconnect";
  assert.equal(detail(blocked).items[0].needsUpdate, true);
  assert.equal(detail(blocked).text, undefined);
  for (const patch of [
    { kind: "changes" },
    { revision: "0".repeat(64) },
    { ref: healthRef("wrong") },
    { checked: false },
  ]) {
    assert.throws(() => checkFollow(db, auth, { ...intent, ...patch }, clock), {
      status: 409,
    });
  }
  for (const patch of [
    { posted: true },
    { checked: "true" },
    { kind: "other" },
    { time: +clock },
    { link: "x" },
  ])
    assert.throws(() => checkFollow(db, auth, { ...intent, ...patch }, clock), {
      status: 400,
    });
});
test("strict 48 hours spans DST; approaching slots and local midnight reopen work at distinct instants", () => {
  const db = fixture();
  assert.equal(
    queue(db, new Date(+clock - 1)).rows[0].tasks.some(
      (t) => t.kind === "overdue",
    ),
    false,
  );
  const checked = toggle(toggle(toggle(db), "changes"), "approved");
  const at = (ms) => queue(checked, new Date(+clock + ms));
  assert.equal(dailyTotals(at(hour - 1).rows).checked, 3);
  assert.equal(dailyTotals(at(hour).rows).checked, 2);
  assert.equal(at(hour).rows[0].tasks[0].count, 2);
  assert.equal(dailyTotals(at(2 * hour - 1).rows).checked, 2);
  assert.equal(dailyTotals(at(2 * hour).rows).checked, 1);
  assert.equal(at(2 * hour).refreshAt, Date.parse("2027-03-15T04:00:00Z"));
  assert.equal(dailyTotals(at(12 * hour - 1).rows).checked, 1);
  assert.equal(dailyTotals(at(12 * hour).rows).checked, 0);
  assert.throws(
    () =>
      checkFollow(db, auth, proof(db, "changes"), new Date(+clock + 12 * hour)),
    { status: 409 },
  );
});
test("malformed remote approval records or ambiguous grants pause one workspace without losing healthy peers", () => {
  for (const status of ["Approved", "Changes requested", "In review"]) {
    const db = { clients: [client(), client(2)] };
    db.clients[0].posts[0] = {
      ...db.clients[0].posts[0],
      remote: true,
      status,
      accounts: "bad",
    };
    const q = queue(db);
    assert.equal(q.rows.length, 1);
    assert.equal(q.rows[0].name, "Studio 2");
    assert.equal(q.paused[0].name, "Studio 1");
  }
  const db = fixture(),
    intent = proof(db);
  db.clients[0].reviewerLink.token = "bad!";
  assert.equal(queue(db).paused.length, 1);
  db.clients[0].reviewerLink.token = "review1";
  db.clients.push(client(2));
  db.clients[1].link.token = "review1";
  assert.equal(queue(db).paused.length, 2);
  assert.throws(() => checkFollow(db, auth, intent, clock), { status: 409 });
});
test("a repeated midnight resets progress at the first occurrence in the client's zone", () => {
  const now = new Date("2027-11-06T20:00:00Z"),
    first = Date.parse("2027-11-07T04:00:00Z");
  const c = client(1, now);
  c.zone = "America/Havana";
  c.posts = c.posts.filter((p) => p.status === "Changes requested");
  const db = { clients: [c] };
  const input = proof(db, "changes", now),
    saved = checkFollow(db, auth, input, now).next;
  assert.equal(queue(saved, now).refreshAt, first);
  assert.equal(task(saved, "changes", new Date(first - 1)).checked, true);
  assert.equal(task(saved, "changes", new Date(first)).checked, false);
});
test("browser evidence: conservative server-relative deadline, exact action and response identity", () => {
  const db = fixture(),
    q = { ...queue(db), start: 500 };
  const r = q.rows[0],
    t = r.tasks[0],
    input = proof(db);
  assert.equal(timeLeft(q, r.ref, 500 + hour), 0);
  assert.equal(timeLeft(q, r.ref, 499 + hour), 1);
  assert.equal(timeLeft(q, "missing", 600), 0);
  assert.ok(followMatch(r, t, detail(db)));
  const result = checkFollow(db, auth, input, clock).result;
  assert.ok(progressMatch(input, result));
  for (const k of Object.keys(result))
    assert.ok(!progressMatch(input, { ...result, [k]: null }));
  assert.ok(!followMatch(r, t, detail(db, "changes")));
});

test("synthetic API: private progress only, no provider calls, restart persistence, rollback, stale proof, duplicate race and scoped denial", async (t) => {
  const path = "/api/agency/follow-up",
    dir = mkdtempSync(join(tmpdir(), "sdm-daily-test-"));
  let api,
    cookie = "",
    calls = 0;
  t.after(async () => {
    if (api) await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const now = new Date();
  const a = client(1, now),
    b = client(2, now);
  a.posts[0].reviewRequestedAt = new Date(+now - 72 * hour).toISOString();
  mkdirSync(join(dir, "private"));
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({ clients: [a, b] }),
  );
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
  assert.equal((await call(path, { checked: true })).status, 403);
  await stop();
  await start();
  const fetchTask = async () => {
    const response = await call(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const { rows } = await response.json();
    const r = rows.find((x) => x.name === a.name);
    return r.tasks.find((t) => t.kind === "overdue");
  };
  const item = await fetchTask(),
    ref = healthRef(a.id),
    url = "/api/client/" + a.id;
  const { kind, revision } = item,
    params = { ref, kind, revision, checked: true };
  const detailPath = path + "/" + ref + "/" + kind + "?revision=" + revision;
  const suffix = "?follow=" + revision + "&kind=" + kind;
  const original = await (await call(url)).json();
  const reminder = await (await call(detailPath)).json();
  assert.ok(followMatch({ ref }, item, reminder));
  assert.match(reminder.text, /Hi Studio 1 team/);
  assert.doesNotMatch(
    JSON.stringify(reminder),
    /review1|editor1|feedback|https:|Private caption 2-/,
  );
  assert.deepEqual((await (await call(url + suffix)).json()).client, original);
  assert.equal((await call("/api/client/" + b.id + suffix)).status, 409);
  for (const scope of [
    { "x-client": "review1" },
    { "x-client": "editor1" },
    { "x-connection": "unknown" },
    { cookie: "" },
  ]) {
    for (const route of [path, detailPath, url + suffix])
      assert.equal((await call(route, null, scope)).status, 403);
    assert.equal((await call(path, params, scope)).status, 403);
  }
  assert.equal(
    (await call(path, { ...params, status: "Approved" })).status,
    400,
  );
  const tmp = join(dir, "private/state.tmp");
  mkdirSync(tmp);
  assert.equal((await call(path, params)).status, 500);
  assert.deepEqual(await fetchTask(), item);
  rmSync(tmp, { recursive: true });
  const results = await Promise.all([call(path, params), call(path, params)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.ok(progressMatch(params, await results.find((r) => r.ok).json()));
  assert.equal((await call(detailPath)).status, 409);
  assert.equal((await call(url + suffix)).status, 409);
  assert.equal((await fetchTask()).checked, true);
  assert.deepEqual(await (await call(url)).json(), original);
  for (const token of ["review1", "editor1"]) {
    const resp = await call(url, null, { "x-client": token });
    assert.equal(resp.status, 200);
    assert.doesNotMatch(
      await resp.text(),
      /followChecks|checked|digest|Reminder on hold/,
    );
  }
  await stop();
  await start();
  const resumed = await fetchTask();
  assert.equal(resumed.checked, true);
  assert.notEqual(resumed.revision, revision);
  assert.equal((await call(path, { ...params, checked: false })).status, 409);
  assert.equal(
    (
      await call(path, {
        ...params,
        checked: false,
        revision: resumed.revision,
      })
    ).status,
    200,
  );
  assert.equal((await fetchTask()).checked, false);
  assert.equal(calls, 0);
});
