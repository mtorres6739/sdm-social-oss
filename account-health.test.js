import test from "node:test";
import assert from "node:assert/strict";
import {
  accountHealth,
  postAbsences,
  pendingImpact,
  healthRef,
} from "./account-health.js";
import { healthRows, batchResults, reasons } from "./client/health.js";
import { initial } from "./initial.js";
import { restoreRoster } from "./audience-readiness.js";
import { clientSummary } from "./client/summary.js";
import { dashboardRows, workQueue } from "./client/dashboard.js";
import { matchingRoster, withLocalEdits } from "./fixtures/matching.mjs";
import {
  refreshMatches,
  stageMatches,
  matchReview,
} from "./profile-matches.js";
const now = new Date("2026-12-01T12:30:00Z");
const one = (id = "one") => ({
  id,
  name: "Studio " + id,
  workspace: id,
  zone: "America/Phoenix",
  profiles: ["private-profile-" + id],
  accounts: [1, 2].map((n) => ({
    id: "private-account-" + id + n,
    profileId: "private-profile-" + id,
    platform: "instagram",
    status: "connected",
  })),
  posts: [
    {
      id: "private-post-" + id,
      caption: "private-caption",
      status: "Scheduled",
      accounts: ["private-account-" + id + "1"],
      when: "2026-12-03T08:00",
      media: ["https://private.example.test/image"],
    },
  ],
});
const health = (clients) => accountHealth({ clients }, now);
const row = (c) => health([c]).rows[0];
const pending = (db, id) => {
  const review = matchReview(db, id);
  return stageMatches(db, id, {
    confirm: true,
    revision: review.revision,
    pairs: review.profiles.map((p) => ({ profile: p.id, workspace: id })),
  });
};

test("100 clients get one priority each, account counts are not network counts and secondary issues stay visible", () => {
  const clients = Array.from({ length: 100 }, (_, i) => one("client-" + i));
  clients[0].accounts[0].status = "Reconnect";
  clients[0].posts[0].status = "Failed";
  clients[1].posts[0].when = "2027-01-01T10:00";
  clients[2].posts[0].when = "";
  clients[3].posts = [];
  clients[4].posts[0].agencyOnly = true;
  clients[5].posts[0].media.push("/media/foreign.jpg");
  clients[6].posts.push({
    ...clients[6].posts[0],
    id: "another",
    status: "Approved",
    accounts: ["retired"],
  });
  clients[7].accounts[0].status = "Paused";
  const before = structuredClone(clients);
  const state = health([
    ...clients,
    { ...one("demo"), demo: true },
    { ...one("hidden"), agencyOnly: true },
  ]);
  assert.deepEqual(clients, before);
  assert.equal(state.rows.length, 100);
  const [lost, gap, dates, empty, hidden, media, unready, unknown, clear] =
    state.rows;
  assert.equal(lost.category, "connections");
  assert.deepEqual(lost.issues, ["reconnect", "failed", "gap"]);
  assert.equal(gap.category, "schedule");
  assert.equal(dates.category, "calendar");
  assert.deepEqual(dates.issues, ["dates", "undated"]);
  assert.deepEqual(empty.issues, ["empty"]);
  assert.deepEqual(hidden.issues, ["hidden"]);
  assert.match(reasons(media), /unverified library/);
  assert.ok(unready.issues.includes("unready"));
  assert.equal(unknown.category, "connections");
  assert.equal(clear.category, "clear");
  assert.equal(clear.connected, 2);
  assert.equal(clear.attached, 1);
  assert.equal(healthRows(state.rows, "clear", "").length, 92);
  assert.equal(healthRows(state.rows, "schedule", " CLIENT-1 ").length, 1);
  assert.doesNotMatch(JSON.stringify(state), /private-|https?:|foreign.jpg/);
});

test("saved library checks agree with held previews without testing file availability", () => {
  const image = "/media/8ec055b4-4c0d-4329-937a-a8847a2f0fa1.jpg";
  for (const [src, library, other, bad] of [
    [image, [image], [], false],
    [image, [], [], true],
    [image, [image, image], [], true],
    [image, [image], [image], true],
    [image, [], [image], true],
    [image + "?edit", [image + "?edit"], [], true],
    ["/media/legacy.jpg", ["/media/legacy.jpg"], [], true],
  ]) {
    const c = one(),
      archive = { ...one("archive"), agencyOnly: true, library: other };
    c.library = library;
    c.posts[0].media.push(src, src);
    c.posts.push({
      ...c.posts[0],
      id: "omitted",
      agencyOnly: true,
      media: ["/media/unrelated.jpg"],
    });
    const regular = health([c, archive]).rows[0];
    assert.equal(regular.mediaIssues, bad ? 1 : 0);
    assert.equal(regular.issues.includes("media"), bad);
    c.matchState = "review";
    const held = health([c, archive]).rows[0];
    assert.equal(held.category, "matches");
    assert.equal(held.visible, 1);
    assert.equal(held.unverifiedLinks, bad ? 2 : 0);
    assert.equal(held.excluded, bad ? 3 : 1);
    assert.doesNotMatch(
      JSON.stringify([held, regular]),
      /8ec055|calendar-photo|private-|https?:|\.jpg/,
    );
  }
});

test("held previews count only eligible records and never manufacture gaps or missing provider evidence", () => {
  const db = refreshMatches(withLocalEdits(initial(matchingRoster(), [])));
  const health = accountHealth(db, now);
  assert.equal(health.review.length, 1);
  assert.equal(health.review[0].length, 2);
  for (const r of health.rows) {
    assert.equal(r.category, "matches");
    assert.deepEqual(r.issues, ["review"]);
    assert.equal(r.upcoming, undefined);
    assert.equal(r.connected, undefined);
  }
  assert.ok(health.rows.some((r) => r.omitted));
  assert.doesNotMatch(
    JSON.stringify(health),
    /remote1|internal edit|Local-only planning|Juniper East|east_studio|abc-1.jpg|eastlink/i,
  );
  db.syncedAt = now.toISOString();
  for (const timestamp of [
    undefined,
    "2026-02-30T05:00:00Z",
    "2027-01-01T00:00:00Z",
  ]) {
    db.postsSyncedAt = timestamp;
    assert.equal(accountHealth(db, now).postsSyncedAt, null);
  }
});

test("unresolved scheduled records cannot establish a gap, and unnamed directory entries are navigable", () => {
  const c = one();
  delete c.name;
  c.posts.push({ ...c.posts[0], id: "published", status: "Published" });
  c.posts[0].agencyOnly = true;
  const summary = clientSummary([c], now);
  assert.equal(summary[0].name, "Unnamed workspace");
  const [entry] = dashboardRows(summary, 14);
  assert.equal(entry.actions.check.cta, "Check schedule");
  assert.equal(entry.actions.empty, undefined);
  assert.equal(entry.actions.all.reason, "Schedule unverified");
  assert.equal(summary[0].schedule.unverified, 0);
  assert.equal(summary[0].schedule.excluded, 1);
  assert.equal(
    workQueue(dashboardRows(summary, 14), "all", "unnamed")[0].client.id,
    c.id,
  );
  const r = row(c);
  assert.equal(r.omitted, 1);
  assert.equal(r.visible, 1);
  assert.equal(r.upcoming, null);
  assert.ok(!r.issues.includes("gap"));
  assert.equal(c.name, undefined);
});
test("ambiguous identities never mix client evidence; labels and legacy identifiers are safe", () => {
  const a = one("one"),
    b = one("two");
  assert.throws(() => health([a, structuredClone(a)]), { status: 409 });
  assert.throws(() => health([a, { ...b, id: "../two" }]), { status: 409 });
  b.accounts[0].id = a.accounts[0].id;
  assert.ok(
    health([a, b]).rows.every(
      (r) => r.issues.includes("ownership") && r.connected === null,
    ),
  );
  const legacy = one("private-profile-fallback");
  delete legacy.workspace;
  legacy.name = legacy.id;
  assert.doesNotMatch(JSON.stringify(health([legacy])), /private-/);
  for (const name of [undefined, null, {}, false]) {
    const db = { clients: [{ ...a, name }] };
    restoreRoster(db);
    assert.equal(
      healthRows(accountHealth(db, now).rows, "all", "unnamed").length,
      1,
    );
    assert.deepEqual(db.clients[0].name, name);
  }
  const clients = [
    { ...a, name: "Studio" },
    { ...b, name: "Studio" },
    { ...one("three"), name: "Studio · Workspace 1" },
  ];
  const rows = health(clients).rows;
  assert.equal(new Set(rows.map((r) => r.name)).size, 3);
  assert.deepEqual(health(clients.reverse()).rows.reverse(), rows);
});

test("successive imports compare distinct visible remote records only under unchanged routing; never assert deletion", () => {
  const c = one(),
    p = c.posts[0];
  p.remote = true;
  c.posts.push(
    { ...p, id: "archived", agencyOnly: true },
    { ...p, id: "local", remote: false },
    { ...p, id: "still-here" },
  );
  const before = { clients: [c], postsSyncedAt: "2026-11-01T00:00:00Z" };
  const after = {
    clients: [{ ...c, posts: [] }],
    postsSyncedAt: "2026-12-01T00:00:00Z",
  };
  const incoming = [{ id: "still-here" }];
  after.postAbsences = postAbsences(before, after, incoming);
  assert.equal(after.postAbsences[0].count, 1);
  assert.doesNotMatch(JSON.stringify(after.postAbsences), /private-/);
  const [record] = accountHealth(after, now).rows;
  assert.equal(record.absent, 1);
  assert.match(reasons(record), /1 prior post not in latest import/);
  for (const change of [
    (d) => (d.clients[0].matchState = "pending"),
    (d) => d.clients[0].accounts.pop(),
    (d) => d.clients[0].profiles.push("another"),
    (d) => (d.clients[0].reportingHold = true),
    (d) => (d.postsSyncedAt = null),
    (d) => d.clients.push(structuredClone(c)),
  ]) {
    const copy = structuredClone(after);
    change(copy);
    assert.deepEqual(postAbsences(before, copy, incoming), []);
  }
  assert.deepEqual(postAbsences(before, after, [...incoming, p]), []);
  assert.equal(
    accountHealth({ ...after, postsSyncedAt: before.postsSyncedAt }, now)
      .rows[0].absent,
    0,
  );
});

test("a shared sync resolves workspaces independently, invalidates changed decisions and binds destination-loss evidence", () => {
  const seed = matchingRoster();
  seed.workspaces[1].name = seed.workspaces[0].name;
  seed.profiles[1].name = seed.profiles[0].name;
  const db = pending(refreshMatches(initial(seed, [])), "east");
  const west = db.clients.find((c) => c.id === "west");
  west.posts.push({
    id: "local",
    accounts: ["lost"],
    status: "Approved",
    caption: "private-caption",
    when: "2026-12-15T10:00",
  });
  const preview = pendingImpact(db);
  const members = preview.groups[0].workspaces;
  assert.equal(new Set(members.map((w) => w.name)).size, 2);
  assert.equal(
    new Set(members.flatMap((w) => w.profiles.map((p) => p.label))).size,
    2,
  );
  assert.equal(members.find((w) => w.id === healthRef("west")).resets, 1);
  assert.doesNotMatch(
    JSON.stringify(preview),
    /private-|lost|east_studio|west_studio|Juniper East/,
  );
  west.posts[0].accounts = ["different"];
  assert.notEqual(pendingImpact(db).binding, preview.binding);
  const outcome = (d) =>
    batchResults(preview.groups, accountHealth(d, now).rows).map(
      (x) => x.status,
    );
  assert.deepEqual(outcome(db), ["Pending", "Pending"]);
  assert.deepEqual(
    outcome(refreshMatches(structuredClone(db), true, new Set(["p1"]))),
    ["Open invitation", "Open invitation"],
  );
  const confirmed = refreshMatches(structuredClone(db), true);
  assert.deepEqual(outcome(confirmed), ["Verified", "Unassigned"]);
  for (const key of ["roster", "confirmedAt"]) {
    const other = structuredClone(confirmed);
    other.matchSets[0][key] = "changed";
    assert.deepEqual(outcome(other), ["Review again", "Review again"]);
  }
  const rows = accountHealth(confirmed, now).rows;
  assert.equal(
    batchResults(preview.groups, [...rows, ...rows])[0].status,
    "Review again",
  );
  assert.equal(batchResults(preview.groups, [])[0].status, "Review again");
});
