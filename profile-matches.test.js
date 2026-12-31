import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { initial } from "./initial.js";
import { testApi } from "./fixtures/isolated-api.mjs";
import { matchingRoster, withLocalEdits } from "./fixtures/matching.mjs";
import {
  profileOwners,
  matchReview,
  refreshMatches,
  stageMatches,
  held,
} from "./profile-matches.js";
import {
  directory,
  providerArchive,
  invitationOpen,
  accountListings,
} from "./providers.js";
import { clientSummary } from "./client/summary.js";
import { dashboardRows, workQueue } from "./client/dashboard.js";
import { analyticsSnapshot } from "./client/analytics.js";

async function confirmedSync(call, headers = {}, status = 200) {
  const { revision, expires } = await call("agency/sync-impact", null, headers);
  return call("sync", { revision, expires, confirm: true }, headers, status);
}
const selected = [
  { profile: "p1", workspace: "east" },
  { profile: "p2", workspace: "west" },
];
const fresh = () =>
  refreshMatches(withLocalEdits(initial(matchingRoster(), [])));
const decision = (db, pairs = selected) => ({
  confirm: true,
  revision: matchReview(db, "east").revision,
  pairs,
});
const workspace = (db, id) => db.clients.find((c) => c.id === id);
function apply(db, roster = matchingRoster()) {
  const clients = directory(roster, [], profileOwners(db));
  for (const c of clients) {
    const old = workspace(db, c.id);
    if (old?.matchState) c.matchState = old.matchState;
  }
  return refreshMatches(
    {
      ...db,
      clients,
      profileLabels: roster.profiles.map(({ id, name }) => ({ id, name })),
    },
    true,
  );
}

test("matching requires all explicit scoped choices, freshness and confirmation", () => {
  const db = fresh(),
    body = decision(db);
  const view = matchReview(db, "east");
  assert.equal(view.state, "review");
  assert.equal(view.profiles.length, 2);
  assert.doesNotMatch(
    JSON.stringify(view),
    /Internal edit|Local decision|East content|eastlink|inviteUrl|connectUrl/,
  );
  for (const id of ["sunny-side", "shared", "missing"])
    assert.throws(() => matchReview(db, id), { status: 404 });
  for (const pairs of [
    [],
    [selected[0]],
    [selected[0], selected[0]],
    [selected[0], { ...selected[1], workspace: "shared" }],
    [null, null],
  ]) {
    assert.throws(() => stageMatches(db, "east", { ...body, pairs }), {
      status: 400,
    });
  }
  assert.throws(() => stageMatches(db, "east", { ...body, confirm: false }), {
    status: 400,
  });
  const next = stageMatches(db, "east", body);
  assert.ok(workspace(db, "east").link);
  assert.equal(workspace(next, "east").link, undefined);
  assert.equal(matchReview(next, "east").state, "pending");
  assert.throws(() => stageMatches(next, "east", body), { status: 409 });
  workspace(db, "east").accounts[0].username = "different";
  assert.throws(() => stageMatches(db, "east", body), { status: 409 });
});

test("matching preserves ID pairs through provider reordering, but requires fresh review on identity drift", () => {
  const db = fresh();
  const next = stageMatches(db, "east", decision(db));
  const seed = matchingRoster();
  seed.profiles.reverse();
  seed.workspaces.reverse();
  const synced = apply(next, seed);
  assert.equal(matchReview(synced, "east").state, "confirmed");
  assert.deepEqual(workspace(synced, "west").profiles, ["p2"]);
  for (const alter of [
    (seed) => (seed.accounts[1].displayName = "renamed"),
    (seed) => (seed.accounts[1].username = "different"),
    (seed) => (seed.accounts[1].id = "new"),
    (seed) => (seed.workspaces[1].name = "new owner"),
    (seed) => (seed.profiles[0].name = "new profile label"),
    (seed) => seed.profiles.pop(),
  ]) {
    const roster = matchingRoster();
    alter(roster);
    const result = apply(structuredClone(next), roster);
    assert.equal(matchReview(result, "east").state, "review");
    assert.throws(() => analyticsSnapshot(result, "2026-11", "west"), {
      status: 409,
    });
  }
});

test("a renamed profile cannot silently transfer to an unrelated client with an active share", () => {
  for (const pooled of [false, true]) {
    const data = matchingRoster();
    if (!pooled) {
      data.workspaces.pop();
      data.profiles.pop();
      data.accounts.pop();
    }
    data.workspaces.push({ id: "other", name: "Cedar" });
    const db = refreshMatches(initial(data, []));
    const target = workspace(db, "other");
    target.link = { token: "gone", expires: Date.now() + 1e5 };
    data.profiles.at(-1).name = "Cedar";
    const clients = directory(data, []);
    workspace({ clients }, "other").link = target.link;
    const next = refreshMatches({ ...db, clients }, true);
    const renamed = matchReview(next, "other").profiles.find(
      (p) => p.id === data.profiles.at(-1).id,
    );
    assert.equal(renamed.previousOwner, "east");
    assert.equal(renamed.owner, "other");
    assert.equal(
      new Map(next.profileHistory).get("profile:" + renamed.id),
      "east",
    );
    assert.equal(held(workspace(next, "other")), true);
    assert.equal(workspace(next, "other").link, undefined);
    assert.equal(held(workspace(next, "east")), true);
    assert.throws(() => analyticsSnapshot(next, "2026-11", "other"), {
      status: 409,
    });
  }
});

test("singleton replacement and disappearing workspaces suspend existing grants; brand changes do not", () => {
  const seed = matchingRoster();
  seed.workspaces.pop();
  seed.profiles.pop();
  seed.accounts.pop();
  const db = refreshMatches(initial(seed, []));
  const east = workspace(db, "east");
  assert.equal(held(east), false);
  east.link = { token: "old", expires: Date.now() + 50000 };
  const replacement = structuredClone(east);
  replacement.profiles = ["replacement"];
  replacement.accounts = [
    {
      id: "replacement-account",
      profileId: "replacement",
      platform: "instagram",
    },
  ];
  const reassigned = refreshMatches({ ...db, clients: [replacement] }, true);
  assert.ok(held(replacement));
  assert.equal(replacement.link, undefined);
  assert.equal(matchReview(reassigned, "east").profiles[0].id, "replacement");
  east.matchMissing = true;
  refreshMatches(db);
  assert.ok(held(east));
  assert.equal(east.link, undefined);
  const pooled = fresh();
  const split = apply(stageMatches(pooled, "east", decision(pooled)));
  workspace(split, "east").website = "https://edited.example";
  workspace(split, "west").link = {
    token: "stillvalid",
    expires: Date.now() + 1e5,
  };
  refreshMatches(split);
  assert.equal(held(workspace(split, "west")), false);
  assert.equal(workspace(split, "west").link.token, "stillvalid");
});
test("retiring a deleted profile needs explicit confirmation; a returning ID requires review", () => {
  const db = fresh();
  const split = apply(stageMatches(db, "east", decision(db)));
  const remaining = matchingRoster();
  remaining.profiles.pop();
  remaining.accounts.pop();
  const late = apply(split, remaining);
  assert.equal(matchReview(late, "east").state, "review");
  assert.deepEqual(matchReview(late, "east").missing, ["p2"]);
  const choice = decision(late, [selected[0]]);
  assert.throws(() => stageMatches(late, "east", choice), { status: 400 });
  const pending = stageMatches(late, "east", { ...choice, retire: ["p2"] });
  const final = apply(pending, remaining);
  assert.equal(workspace(final, "east").matchState, "confirmed");
  assert.equal(workspace(final, "west").matchState, "unassigned");
  assert.equal(matchReview(apply(final), "east").state, "review");
});
test("unmatched and mixed records have one archive home on import and during a missing-owner sync", () => {
  const roster = matchingRoster();
  roster.profiles.pop();
  const saved = initial(roster, []);
  assert.equal(workspace(saved, "shared").posts.length, 4);
  assert.equal(
    saved.clients.filter((c) => !c.demo).flatMap((c) => c.posts).length,
    roster.posts.length,
  );
  const moved = matchingRoster();
  moved.workspaces.pop();
  const mapped = directory(moved, [], new Map([["p2", "west"]]));
  const archive = providerArchive(mapped, moved.posts, moved.accounts);
  assert.equal(archive.agencyOnly, true);
  assert.equal(archive.posts.length, 4);
  assert.equal(workspace({ clients: mapped }, "east").posts.length, 1);
});
test("held workspaces route dashboard actions to matching, never a planning modal", () => {
  const rows = dashboardRows(clientSummary(fresh().clients), 14);
  const tasks = workQueue(rows, "priority");
  assert.equal(tasks.length, 2);
  for (const task of tasks) assert.equal(task.action.modal, "matches");
  for (const row of rows)
    assert.ok(Object.values(row.actions).every((a) => a.modal !== "month"));
});

test("existing grants cannot inherit a first same-name match or outlive a disappearing profile", () => {
  const seed = matchingRoster();
  seed.workspaces.pop();
  seed.profiles.pop();
  seed.accounts.pop();
  const db = refreshMatches(
    initial({ ...seed, profiles: [], accounts: [] }, []),
  );
  const [east] = directory(seed, []).filter((c) => c.workspace);
  east.link = { token: "invite", expires: Date.now() + 1e5 };
  const incoming = refreshMatches({ ...db, clients: [east] }, true);
  assert.equal(held(east), true);
  assert.equal(east.link, undefined);
  assert.equal(matchReview(incoming, "east").state, "review");
  const old = refreshMatches(initial(seed, []));
  const owner = workspace(old, "east");
  owner.profiles = [];
  owner.accounts = [];
  owner.connectUrl = "https://example.test";
  refreshMatches(old, true);
  assert.equal(held(owner), true);
  assert.equal(owner.connectUrl, undefined);
});

test("provider invitations keep a pending match paused until a new posting read clears them", () => {
  const db = fresh();
  const staged = stageMatches(db, "east", decision(db));
  const clients = directory(matchingRoster(), [], profileOwners(staged));
  const invitation = {
    profileId: "p2",
    expiresAt: new Date(Date.now() + 1e6).toISOString(),
  };
  assert.equal(invitationOpen(invitation), true);
  assert.equal(invitationOpen({ ...invitation, status: "revoked" }), false);
  assert.equal(
    invitationOpen({ ...invitation, expiresAt: "2000-01-01" }),
    false,
  );
  const blocked = refreshMatches({ ...staged, clients }, true, new Set(["p2"]));
  const view = matchReview(blocked, "east");
  assert.equal(view.state, "pending");
  assert.deepEqual(view.outstanding, ["p2"]);
  assert.deepEqual(
    matchReview(refreshMatches(structuredClone(blocked)), "west").outstanding,
    ["p2"],
  );
  assert.equal(held(workspace(blocked, "east")), true);
  assert.throws(() => analyticsSnapshot(blocked, "2026-11", "west"), {
    status: 409,
  });
  const final = refreshMatches(blocked, true, new Set());
  assert.equal(matchReview(final, "west").state, "confirmed");
  assert.equal(new Map(final.profileHistory).get("profile:p2"), "west");
});

test("retirement handles legacy posting-only owners and missing pinned workspaces without auto-release", () => {
  for (const legacy of [true, false]) {
    const seed = matchingRoster();
    let db;
    if (legacy) {
      db = refreshMatches(initial({ ...seed, workspaces: [] }, []));
      const prior = workspace(db, "p1");
      prior.accounts = [];
      prior.profiles = [];
      prior.posts = [];
      db.clients = [...directory(seed, []), prior];
    } else {
      db = fresh();
      db = apply(stageMatches(db, "east", decision(db)));
      seed.workspaces.pop();
      db.clients = directory(seed, [], profileOwners(db), db.clients);
      assert.equal(workspace(db, "west").matchMissing, true);
      assert.deepEqual(workspace(db, "east").profiles, ["p1"]);
    }
    const previous = legacy ? "p1" : "west";
    refreshMatches(db, true);
    const view = matchReview(db, "east");
    assert.deepEqual(view.former, [previous]);
    assert.equal(view.problem, "");
    const choice = decision(
      db,
      selected.map((p) => ({ ...p, workspace: "east" })),
    );
    assert.throws(() => stageMatches(db, "east", choice), { status: 400 });
    const retireOwners = [previous];
    assert.throws(
      () =>
        stageMatches(db, "east", {
          ...choice,
          retireOwners,
          pairs: choice.pairs.map((p) => ({ ...p, workspace: previous })),
        }),
      { status: 400 },
    );
    const next = stageMatches(db, "east", { ...choice, retireOwners });
    const owner = workspace(next, previous);
    owner.accounts = [];
    owner.profiles = [];
    owner.posts = [];
    next.clients = [...directory(seed, [], profileOwners(next)), owner];
    refreshMatches(next, true);
    assert.equal(workspace(next, "east").matchState, "confirmed");
    assert.equal(workspace(next, previous).matchState, "unassigned");
    assert.equal(held(owner), true);
  }
});

test("confirmed multi-profile business does not receive mixed-profile history", () => {
  const db = fresh();
  const pairs = selected.map((x) => ({ ...x, workspace: "east" }));
  const result = apply(stageMatches(db, "west", decision(db, pairs)));
  assert.equal(workspace(result, "east").matchState, "confirmed");
  assert.equal(workspace(result, "west").matchState, "unassigned");
  assert.ok(!workspace(result, "east").posts.some((p) => p.id === "mixed"));
  assert.throws(() => analyticsSnapshot(result, "2026-11", "west"), {
    status: 409,
  });
});

test("agency-only matching, rollback, stale tabs, explicit mocked sync, restart, transfer and access isolation", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-match-"));
  const store = join(dir, "private");
  mkdirSync(store);
  const db = fresh();
  writeFileSync(join(store, "state.json"), JSON.stringify(db));
  let api,
    cookie,
    providerReads = 0;
  const route = "agency/profile-matches/east";
  const call = async (path, body = null, headers = {}, expected = 200) => {
    const result = await fetch(
      "http://127.0.0.1:" + api.port + "/api/" + path,
      {
        method: body ? "POST" : "GET",
        headers: {
          cookie,
          "x-sdm": "1",
          "content-type": "application/json",
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    const content = await result.json();
    assert.equal(result.status, expected, path + " " + (content.message || ""));
    if (path === "login")
      cookie = result.headers.get("set-cookie").split(";")[0];
    return content;
  };
  const start = async () => {
    api = await testApi(dir, { matching: true, traceProviders: true });
    api.child.on("message", (m) => {
      if (m === "mock-fetch") providerReads++;
    });
    cookie = "";
    await call(route, null, {}, 403);
    await call("client/east", null, { "x-sdm-calendar": "1" }, 403);
    await call("login", { password: "temporary-test" });
  };
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  await start();
  const inspect = () =>
    JSON.parse(
      gunzipSync(readFileSync(join(store, "state.json.gz"))).toString(),
    );
  const view = await call(route);
  const calendar = { "x-sdm-calendar": "1" };
  const displayed = await call("client/east", null, calendar);
  assert.equal(displayed.calendarCheck.omitted, 1);
  assert.equal(displayed.posts.length, 4);
  assert.ok(displayed.posts.every((p) => p.agencyOnly && !p.media.length));
  assert.doesNotMatch(
    JSON.stringify(displayed),
    /Local decision|Unmatched|Combined|remote-draft|eastlink|invitation|abc-1|East services/,
  );
  const pooled = await call("client/west", null, calendar);
  assert.equal(pooled.posts.length, 0);
  assert.equal(pooled.calendarCheck.related[0].id, "east");
  assert.doesNotMatch(
    JSON.stringify(pooled),
    /East content|West content|Internal edit/,
  );
  assert.deepEqual(await call("client/east", null, calendar), displayed);
  assert.equal(providerReads, 0);
  assert.equal(
    readFileSync(join(store, "state.json"), "utf8"),
    JSON.stringify(db),
  );
  const body = { revision: view.revision, pairs: selected, confirm: true };
  for (const headers of [
    { "x-client": "eastlink" },
    { "x-client": "eastreviewerlink" },
    { "x-connection": "eastconnectlink" },
    { "x-client": "" },
  ]) {
    await call(route, null, headers, 403);
    await call("client/east", null, { ...calendar, ...headers }, 403);
    await call(route, body, headers, 403);
  }
  await call("change/east", { action: "link" }, {}, 409);
  await call("media/east", {}, {}, 409);
  await call(
    "change/east",
    { action: "schedule", input: { id: "local-draft", revision: 7 } },
    {},
    409,
  );
  await call("connections", null, { "x-connection": "eastconnectlink" }, 403);
  const path = join(store, "state.tmp");
  mkdirSync(path);
  await call(route, body, {}, 500);
  rmSync(path, { recursive: true });
  assert.equal((await call(route)).revision, body.revision);
  const pending = await call(route, body);
  assert.equal(pending.state, "pending");
  assert.equal(pending.workspaces[0].links, 0);
  const match = { id: "east", revision: pending.revision };
  const verification =
    "agency/sync-impact?match=east&revision=" + pending.revision;
  await call(verification, null, { "x-client": "eastlink" }, 403);
  await call(verification + "x", null, {}, 409);
  const impact = await call(verification);
  assert.equal(impact.sources.zernio, true);
  const verify = {
    confirm: true,
    revision: impact.revision,
    expires: impact.expires,
  };
  await call("sync", verify, {}, 409);
  await call("sync", { ...verify, match, expires: Date.now() - 1 }, {}, 409);
  await call("sync", { ...verify, match: { ...match, id: "west" } }, {}, 409);
  assert.equal(providerReads, 0);
  assert.equal(
    (await call("client/east", null, calendar)).matchState,
    "pending",
  );
  const { revision, expires } = await call("agency/sync-impact");
  const swapped = await call(route, {
    ...body,
    revision: pending.revision,
    pairs: selected.map((p) => ({
      ...p,
      workspace: p.workspace === "east" ? "west" : "east",
    })),
  });
  assert.equal(swapped.state, "pending");
  await call("sync", { ...verify, match }, {}, 409);
  assert.equal(providerReads, 0);
  await call("sync", { confirm: true, revision, expires }, {}, 409);
  await call(route, { ...body, revision: swapped.revision });
  assert.deepEqual(workspace(inspect(), "east").profiles, ["p1", "p2"]);
  await call(route, body, {}, 409);
  await call("agency/analytics/2026-11?client=west", null, {}, 409);
  await api.stop();
  await start();
  assert.equal((await call(route)).state, "pending");
  mkdirSync(path);
  await confirmedSync(call, {}, 500);
  rmSync(path, { recursive: true });
  const saved = await call(route);
  assert.equal(saved.state, "pending");
  const freshImpact = await call(
    "agency/sync-impact?match=east&revision=" + saved.revision,
  );
  await call("sync", {
    confirm: true,
    revision: freshImpact.revision,
    expires: freshImpact.expires,
    match: { id: "east", revision: saved.revision },
  });
  assert.equal((await call(route)).state, "confirmed");
  assert.equal(
    (await call(route)).workspaces.find((w) => w.id === "east").matchState,
    "confirmed",
  );
  await call(verification, null, {}, 409);
  const east = await call("client/east"),
    west = await call("client/west");
  assert.deepEqual(east.profiles, ["p1"]);
  assert.deepEqual(west.profiles, ["p2"]);
  assert.equal(east.services, "East services");
  assert.equal(
    (await call("client/east", null, calendar)).calendarCheck,
    undefined,
  );
  assert.equal(
    east.posts.find((p) => p.archivedReview)?.note,
    "Local decision",
  );
  assert.equal(east.posts.find((p) => p.archivedReview)?.agencyOnly, true);
  assert.deepEqual(west.invites, []);
  assert.equal(west.services, "West services");
  assert.equal(east.library.length, 1);
  assert.equal(west.library, undefined);
  const local = east.posts.find((p) => p.id === "local-draft");
  assert.equal(local.revision, 8);
  assert.equal(local.status, "Draft");
  assert.deepEqual(local.accounts, []);
  assert.equal(
    east.posts.find((p) => p.archivedReview)?.caption,
    "Internal edit",
  );
  assert.equal(
    west.posts.find((p) => p.id === "remote-draft").caption,
    "Original west",
  );
  assert.equal(west.posts.find((p) => p.id === "retired").agencyOnly, true);
  assert.ok(!west.posts.some((p) => p.id === "mixed"));
  assert.equal((await call("client/shared")).posts[0].id, "mixed");
  assert.doesNotMatch(
    JSON.stringify(west),
    /Internal edit|Local decision|East content|local-draft/,
  );
  for (const c of [east, west])
    for (const field of ["link", "reviewerLink", "connectLink", "connectUrl"])
      assert.equal(c[field], undefined);
  assert.equal(
    (await call("agency/analytics/2026-11?client=west")).report.published,
    1,
  );
  assert.equal(
    (await call("agency/analytics/2026-11?client=east")).report.published,
    0,
  );
  await confirmedSync(call);
  assert.equal(
    (await call("client/east")).posts.filter((p) => p.archivedReview).length,
    1,
  );
  const client = await call("change/east", {
    action: "link",
    input: { kind: "review" },
  });
  const editor = { "x-client": client.link.token };
  const projected = await call("client/east", null, editor);
  assert.doesNotMatch(
    JSON.stringify(projected),
    /West content|Internal edit|Local decision|retired|invitation/,
  );
  await call(route, null, editor, 403);
  await call("client/west", null, editor, 403);
  await call("client/east", null, { "x-client": "eastlink" }, 403);
  await confirmedSync(call);
  assert.equal((await call("client/east", null, editor)).id, "east");
});

test("calendar checks deny passwordless preview and retain proven identities across a cosmetic posting sync and restart", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-calendar-"));
  let api,
    cookie = "";
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const store = join(dir, "private");
  mkdirSync(store);
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist/index.html"), "<title>Fixture</title>");
  const file = join(store, "state.json");
  const read = async (path, body, calendar = true) => {
    const res = await fetch("http://127.0.0.1:" + api.port + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "x-sdm": "1",
        "content-type": "application/json",
        ...(calendar ? { "x-sdm-calendar": "1" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, 200, path);
    if (path === "login") cookie = res.headers.get("set-cookie").split(";")[0];
    return res.json();
  };
  writeFileSync(file, JSON.stringify(fresh()));
  api = await testApi(dir, { localPreview: true });
  assert.equal((await read("clients")).preview, true);
  for (const calendar of [true, false]) {
    const guest = await read("client/east", null, calendar);
    assert.deepEqual(guest.posts, []);
    assert.equal(guest.calendarCheck, undefined);
    assert.doesNotMatch(
      JSON.stringify(guest),
      /Internal edit|Local decision|media|invitation/,
    );
  }
  await api.stop();
  // Saved confirmation used an older display label. The mock provider
  // returns the same IDs, platform, handle and connection but a new label.
  const roster = matchingRoster();
  roster.accounts[0].displayName = "Earlier label";
  const original = refreshMatches(initial(roster, []));
  const saved = apply(
    stageMatches(original, "east", decision(original)),
    roster,
  );
  assert.equal(workspace(saved, "east").matchState, "confirmed");
  writeFileSync(file, JSON.stringify(saved));
  const start = async () => {
    api = await testApi(dir, { matching: true });
    cookie = "";
    await read("login", { password: "temporary-test" });
  };
  await start();
  const before = await read("client/east");
  assert.equal(before.matchState, "confirmed");
  assert.equal(before.accounts[0].displayName, "Earlier label");
  const { revision, expires } = await read("agency/sync-impact");
  await read("sync", { revision, expires, confirm: true });
  for (const restart of [false, true]) {
    if (restart) {
      await api.stop();
      await start();
    }
    const current = await read("client/east");
    assert.equal(current.matchState, "confirmed");
    assert.equal(current.calendarCheck, undefined);
    assert.equal(current.accounts[0].displayName, "Juniper East");
    assert.deepEqual(current.profiles, ["p1"]);
    assert.deepEqual((await read("client/west")).profiles, ["p2"]);
  }
});

test("compatible same-owner edits survive while stale versions archive once and listing names follow the owner", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-matching-overlay-"));
  const store = join(dir, "private");
  mkdirSync(store);
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = fresh();
  const east = workspace(db, "east");
  east.accounts[1].platform = "googlebusiness";
  east.google = accountListings(east);
  assert.equal(east.google, "Juniper West");
  const west = workspace(db, "west");
  west.google = "Handwritten guidance";
  writeFileSync(join(store, "state.json"), JSON.stringify(db));
  api = await testApi(dir, { password: "" });
  assert.equal(
    (
      await fetch(
        "http://127.0.0.1:" + api.port + "/api/agency/profile-matches/east",
      )
    ).status,
    403,
  );
  await api.stop();
  for (const version of ["v3", "stale"]) {
    const seed = fresh();
    const client = workspace(seed, "east");
    client.posts.find((p) => p.id === "remote-draft").version = version;
    client.google = east.google;
    client.accounts[1].platform = "googlebusiness";
    workspace(seed, "west").google = west.google;
    writeFileSync(join(store, "state.json"), JSON.stringify(seed));
    rmSync(join(store, "state.json.gz"), { force: true });
    api = await testApi(dir, { matching: true });
    const base = "http://127.0.0.1:" + api.port + "/api/";
    let cookie = "";
    const call = async (path, body) => {
      const res = await fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: { "x-sdm": "1", "content-type": "application/json", cookie },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(res.status, 200, path);
      if (path === "login")
        cookie = res.headers.get("set-cookie").split(";")[0];
      return res.json();
    };
    await call("login", { password: "temporary-test" });
    await confirmedSync(call);
    const current = await call("client/east");
    assert.equal(current.google, "");
    assert.equal((await call("client/west")).google, "Handwritten guidance");
    const original = current.posts.find((p) => p.id === "remote-draft");
    if (version === "v3") {
      assert.equal(original.caption, "Internal edit");
      assert.equal(original.note, "Local decision");
      assert.equal(original.revision, 3);
    } else {
      assert.equal(original.caption, "Original west");
      assert.equal(
        current.posts.find((p) => p.archivedReview).note,
        "Local decision",
      );
    }
    await confirmedSync(call);
    const copies = (await call("client/east")).posts.filter(
      (p) => p.archivedReview,
    );
    assert.equal(copies.length, version === "v3" ? 0 : 1);
    await api.stop();
  }
});
