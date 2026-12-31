import test from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { testApi } from "./fixtures/isolated-api.mjs";
import assert from "node:assert/strict";
import { simpleMatch, verificationOutcome } from "./client/verification.js";
import { matchingRoster } from "./fixtures/matching.mjs";
import { initial } from "./initial.js";
import {
  matchReview,
  refreshMatches,
  stageMatches,
} from "./profile-matches.js";

function sample() {
  const roster = matchingRoster();
  roster.workspaces.pop();
  roster.accounts = roster.accounts.slice(1);
  const db = refreshMatches(initial(roster, []));
  const review = matchReview(db, "east");
  const pending = stageMatches(db, "east", {
    revision: review.revision,
    confirm: true,
    pairs: review.profiles.map((p) => ({ profile: p.id, workspace: "east" })),
  });
  return { review, pending, before: matchReview(pending, "east") };
}
test("a single retained workspace needs no manual routing, but missing, retiring, lost or conflicting records do", () => {
  const { review, pending } = sample();
  assert.equal(simpleMatch(review), true);
  assert.equal(review.state, "review");
  assert.equal(matchReview(pending, "east").state, "pending");
  for (const change of [
    (r) => r.workspaces.push({ ...r.workspaces[0], id: "other" }),
    (r) => (r.profiles[0].previousOwner = "old"),
    (r) => (r.profiles[1].owner = "old"),
    (r) => r.former.push("east"),
    (r) => r.missing.push("p1"),
    (r) => r.workspaces[0].accountsInUse.push(["unknown"]),
    (r) => (r.problem = "conflict"),
    (r) => r.pairs.push({ profile: "p2", workspace: "other" }),
  ]) {
    const changed = structuredClone(review);
    change(changed);
    assert.equal(simpleMatch(changed), false, String(change));
  }
});
test("a saved match or completed sync alone cannot establish verification", () => {
  const { pending, before } = sample();
  const result = (after) => verificationOutcome(before, after, "east");
  assert.equal(result(before), "pending");
  const withInvite = refreshMatches(
    structuredClone(pending),
    true,
    new Set(["p2"]),
  );
  assert.equal(result(matchReview(withInvite, "east")), "invitation");
  const fresh = matchReview(refreshMatches(pending, true), "east");
  assert.equal(result(fresh), "verified");
  for (const change of [
    (r) => (r.workspaces[0].matchState = "pending"),
    (r) => (r.profiles[0].owner = "other"),
    (r) => (r.pairs[0].workspace = "other"),
    (r) => r.pairs.pop(),
    (r) => (r.problem = "gone"),
    (r) => (r.state = "review"),
    (r) => (r.workspaces = []),
  ]) {
    const changed = structuredClone(fresh);
    change(changed);
    assert.equal(result(changed), "changed", String(change));
  }
  fresh.workspaces[0].matchState = "unassigned";
  assert.equal(result(fresh), "unassigned");
});

test("photo and health checks never read providers; only consent for the reviewed groups starts a sync", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-verify-"));
  let api;
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const roster = matchingRoster();
  roster.workspaces[1].name = "Electric Orchard";
  roster.profiles[1].name = "Electric Orchard";
  roster.profiles.push(
    { id: "extra1", name: "Juniper Studio" },
    { id: "extra2", name: "Electric Orchard" },
  );
  let db = refreshMatches(initial(roster, []));
  db.clients.push({
    id: "legacy-private-provider",
    name: " legacy-private-provider ",
    profiles: ["legacy-private-provider"],
    accounts: [],
    posts: [],
    zone: "UTC",
  });
  db.profileLabels.find((p) => p.id === "extra1").name = " a2 ";
  db.profileLabels.find((p) => p.id === "extra2").name = "  p1 ";
  refreshMatches(db);
  const c = db.clients.find((x) => x.id === "east");
  const file = "8ec055b4-4c0d-4329-937a-a8847a2f0fa1.jpg";
  const duplicate = file.replace("fa1.jpg", "fa2.jpg");
  c.library = ["/media/" + file, "/media/" + duplicate];
  db.clients.find((x) => x.demo).library = ["/media/" + duplicate];
  c.posts.find((x) => x.id === "remote1").media = [
    c.library[0],
    c.library[1],
    "https://private.example.test/never.jpg",
  ];
  for (const id of ["east", "west"]) {
    const r = matchReview(db, id);
    db = stageMatches(db, id, {
      confirm: true,
      revision: r.revision,
      pairs: r.profiles.map((p) => ({ profile: p.id, workspace: id })),
    });
  }
  const media = join(dir, "private", "media");
  mkdirSync(media, { recursive: true });
  const bytes = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#154290" },
  })
    .jpeg()
    .toBuffer();
  writeFileSync(join(media, file), bytes);
  writeFileSync(join(media, duplicate), bytes);
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(db));
  api = await testApi(dir, { matching: true, traceProviders: true });
  let calls = 0;
  api.child.on("message", (m) => {
    if (m === "mock-fetch") calls++;
  });
  const base = "http://127.0.0.1:" + api.port;
  const login = async () => {
    const r = await fetch(base + "/api/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-sdm": "1" },
      body: JSON.stringify({ password: "temporary-test" }),
    });
    return r.headers.get("set-cookie").split(";")[0];
  };
  let cookie = await login();
  const get = (path, h = {}) =>
    fetch(base + path, { headers: { cookie, "x-sdm-calendar": "1", ...h } });
  const calendar = await (await get("/api/client/east")).json();
  const visible = calendar.posts.find((x) => x.media.length);
  const photo = visible.media[0];
  assert.equal(visible.unavailable, 2);
  assert.equal(visible.media.length, 1);
  const response = await get(photo);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  // A saved reference proves neither availability nor successful decoding.
  rmSync(join(media, file));
  for (const path of [photo, "/media/" + file]) {
    const unavailable = await get(path);
    assert.equal(unavailable.status, 404);
    assert.match(unavailable.headers.get("cache-control"), /no-store/);
    assert.deepEqual(await unavailable.json(), {
      message: "Image unavailable",
    });
  }
  const absent = await (await get("/api/agency/account-health")).json();
  writeFileSync(join(media, file), bytes);
  assert.deepEqual(Buffer.from(await (await get(photo)).arrayBuffer()), bytes);
  assert.equal(visible.unverifiedLinks, 1);
  const logout = await fetch(base + "/api/logout", {
    method: "POST",
    headers: { cookie, "x-sdm": "1" },
  });
  assert.equal(logout.status, 200);
  assert.equal((await get(photo)).status, 403);
  cookie = await login();
  assert.equal((await get(photo)).status, 200);
  const review = await (await get("/api/agency/profile-matches/east")).json();
  const path = "/api/agency/sync-impact?match=east&revision=" + review.revision;
  const impact = await (await get(path)).json();
  assert.equal(impact.otherPending, 1);
  const health = "/api/agency/account-health";
  const batch = "/api/agency/sync-impact?verifyAll=1";
  const command = "/api/agency/command-center";
  const summary = await get(command);
  assert.match(summary.headers.get("cache-control"), /no-store/);
  const center = await summary.json();
  const directory = await (await get("/api/clients")).json();
  const ref = directory.clients.find((c) => c.id === "east").healthRef;
  const target = "/api/client/east?command=" + ref;
  const checkClient = await fetch(base + target, { headers: { cookie } });
  assert.match(checkClient.headers.get("cache-control"), /no-store/);
  const selection = await checkClient.json();
  assert.deepEqual(
    selection.row,
    center.rows.find((r) => r.id === ref),
  );
  assert.equal(selection.row.summary, undefined);
  assert.ok(selection.client.calendarCheck);
  assert.deepEqual(selection.client.accounts, []);
  assert.equal((await get("/api/client/west?command=" + ref)).status, 409);
  assert.equal((await get("/api/client/east?command=wrong")).status, 409);
  const snapshot = await get(health);
  assert.match(snapshot.headers.get("cache-control"), /no-store/);
  const saved = await snapshot.json();
  assert.equal(saved.pending.length, 2);
  assert.deepEqual(absent.rows, saved.rows);
  assert.ok(
    saved.rows.some((r) => r.excluded === 2 && r.unverifiedLinks === 1),
  );
  assert.doesNotMatch(
    JSON.stringify(saved),
    /8ec055|calendar-photo|private.example|\.jpg/,
  );
  assert.equal(saved.rows.filter((r) => r.match === "pending").length, 2);
  const all = await (await get(batch)).json();
  assert.equal(all.pendingGroups.length, 2);
  assert.equal(Object.hasOwn(all, "blockers"), false);
  assert.deepEqual(saved.pending, center.pending);
  for (const projection of [saved, all, center])
    assert.doesNotMatch(
      JSON.stringify(projection),
      /legacy-private-provider|"\s*(p[12]|a[12]|extra[12])\s*"|east_studio|west_studio|Juniper West|remote1|private-caption/,
    );
  assert.deepEqual(all.pendingGroups, impact.pendingGroups);
  assert.equal((await get(path + "&verifyAll=1")).status, 409);
  const submit = (body, extra = {}) =>
    fetch(base + "/api/sync", {
      method: "POST",
      headers: {
        cookie,
        "x-sdm": "1",
        "content-type": "application/json",
        ...extra,
      },
      body: JSON.stringify(body),
    });
  const consent = {
    confirm: true,
    verifyAll: true,
    revision: all.revision,
    expires: all.expires,
  };
  for (const body of [
    { ...consent, verifyAll: false },
    { ...consent, revision: impact.revision, expires: impact.expires },
    { ...consent, match: { id: "east", revision: review.revision } },
    { ...consent, expires: Date.now() - 1 },
  ])
    assert.equal((await submit(body)).status, 409);
  for (const h of [
    { cookie: "" },
    { "x-client": "eastlink" },
    { "x-client": "" },
    { "x-connection": "eastconnectlink" },
  ]) {
    assert.equal((await get(health, h)).status, 403);
    assert.equal((await get(command, h)).status, 403);
    assert.equal((await get(target, h)).status, 403);
    assert.equal((await get(batch, h)).status, 403);
    assert.equal((await submit(consent, h)).status, 403);
    assert.equal((await get(photo, h)).status, 403);
    assert.equal((await get(path, h)).status, 403);
  }
  assert.equal((await get(photo.replace("/east/", "/west/"))).status, 404);
  assert.equal((await get(photo + "8")).status, 404);
  assert.equal((await get("/media/" + duplicate)).status, 404);
  assert.equal(calls, 0);
  assert.equal((await submit(consent)).status, 200);
  assert.equal(calls, 4);
  // Changed synthetic provider roster cannot verify old choices.
  const after = await (await get(health)).json();
  assert.ok(after.rows.every((row) => !row.verified));
  assert.equal((await submit(consent)).status, 409);
  assert.equal(calls, 4);
  await api.stop();
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(db));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist/index.html"), "Fixture");
  api = await testApi(dir, { localPreview: true });
  for (const [route, status] of [
    [health, 403],
    [command, 403],
    [target, 403],
    [batch, 403],
    [photo, 403],
    ["/media/" + file, 404],
    ["/media/" + duplicate, 404],
    [path, 403],
  ])
    assert.equal(
      (await fetch("http://127.0.0.1:" + api.port + route)).status,
      status,
    );
});
