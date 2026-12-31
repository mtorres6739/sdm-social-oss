import test from "node:test";
import assert from "node:assert/strict";
import { initial } from "./initial.js";
import {
  calendarCheck,
  heldCalendar,
  calendarPhoto,
} from "./calendar-agent.js";
import { matchingRoster, withLocalEdits } from "./fixtures/matching.mjs";
import {
  refreshMatches,
  matchReview,
  stageMatches,
  profileOwners,
} from "./profile-matches.js";
import { directory } from "./providers.js";
import { calendarPosts } from "./client/planning.js";
import {
  previewPosts,
  nearestPostMonth,
  hiddenMedia,
} from "./client/calendar-recovery.js";
import { clientSummary } from "./client/summary.js";
import {
  dashboardRows,
  workQueue,
  queueIntent,
  freshQueueAction,
} from "./client/dashboard.js";

const seed = () =>
  refreshMatches(withLocalEdits(initial(matchingRoster(), [])));
const get = (db, id) => db.clients.find((c) => c.id === id);
const preview = (db, id = "east") => {
  const c = get(db, id);
  const check = calendarCheck(db, c);
  return previewPosts({ ...c, calendarCheck: check });
};
test("held calendars recover local and attributable source previews without changing visibility", () => {
  const db = seed();
  const c = get(db, "east");
  c.posts[0].media = ["https://example.test/should-not-load"];
  const before = structuredClone(db),
    visible = preview(db);
  assert.deepEqual(
    visible.map((p) => [p.id, p.calendarSource]),
    [
      ["remote1", "Profile 1 · Juniper Studio"],
      ["remote2", "Profile 2 · Juniper Studio LLC"],
      ["remote-draft", "Local review copy"],
      ["local-draft", "Local post"],
    ],
  );
  assert.ok(visible.every((p) => p.agencyOnly && p.media.length === 0));
  assert.doesNotMatch(
    JSON.stringify(visible),
    /Local decision|should-not-load|Unmatched|Combined|previous|East services/,
  );
  assert.deepEqual(
    calendarPosts(c).map((p) => p.id),
    ["local-draft"],
  );
  assert.deepEqual(preview(db, "west"), []);
  assert.deepEqual(calendarCheck(db, get(db, "west")).related, [
    { id: "east", name: "Juniper Studio", suggested: true },
  ]);
  assert.equal(calendarCheck(db, get(db, "shared")), null);
  assert.deepEqual(db, before);
});

test("no preview without authentication and no name hint without attributable posts", () => {
  const db = seed();
  const c = get(db, "east");
  const guest = heldCalendar(db, c, false);
  assert.deepEqual(guest.posts, []);
  assert.equal(guest.calendarCheck, undefined);
  assert.doesNotMatch(
    JSON.stringify(guest),
    /Internal edit|East content|invite|media|services/,
  );
  c.posts.find((p) => p.id === "remote2").accounts = ["gone"];
  const west = heldCalendar(db, get(db, "west"), true);
  assert.deepEqual(west.calendarCheck.related, [
    { id: "east", name: "Juniper Studio", suggested: false },
  ]);
  assert.deepEqual(west.posts, []);
  c.posts.find((p) => p.id === "remote1").accounts = ["gone"];
  assert.deepEqual(
    heldCalendar(db, get(db, "west"), true).calendarCheck.related,
    [],
  );
});

test("local network filters use saved destinations without exposing account IDs or failing on a malformed hint", () => {
  const db = seed(),
    c = get(db, "east"),
    post = c.posts.find((p) => p.id === "local-draft");
  const row = () =>
    heldCalendar(db, c, true).posts.find(
      (p) => p.calendarSource === "Local post",
    );
  assert.deepEqual(row().historicalChannels, ["facebook"]);
  assert.deepEqual(row().accounts, [null]);
  post.historicalChannels = "malformed";
  assert.deepEqual(row().historicalChannels, ["facebook"]);
  get(db, "west").accounts.push({ ...c.accounts[1] });
  assert.deepEqual(row().historicalChannels, []);
  assert.deepEqual(row().accounts, []);
});

test("held photo selectors are ordered and exclusive to the same saved post and workspace", () => {
  const db = seed(),
    c = get(db, "east"),
    other = get(db, "west");
  const photo = (n) =>
    "/media/8ec055b4-4c0d-4329-937a-a8847a2f0fa" + n + ".jpg";
  const [a, b, foreign, duplicate] = [1, 2, 3, 4].map(photo);
  c.library = [a, b, duplicate, a + "?other"];
  other.library = [duplicate, foreign];
  const post = c.posts[0];
  post.media = [
    b,
    foreign,
    "https://example.test/do-not-load.jpg",
    duplicate,
    a,
    a + "?other",
    null,
  ];
  const payload = heldCalendar(db, c, true);
  const row = payload.posts[0];
  assert.equal(row.media.length, 2);
  assert.equal(row.unavailable, 5);
  assert.equal(row.unverifiedLinks, 3);
  assert.equal(
    hiddenMedia(row.unavailable, row.unverifiedLinks),
    "Hidden: 3 unverified library links · 2 external or unsupported attachments",
  );
  assert.equal(hiddenMedia(1, 1), "Hidden: 1 unverified library link");
  assert.equal(
    hiddenMedia(1, 0),
    "Hidden: 1 external or unsupported attachment",
  );
  assert.equal(hiddenMedia(1, undefined), "1 attachment hidden");
  assert.equal(hiddenMedia(0, 0), "");
  assert.ok(
    row.media.every((x) =>
      /^\/api\/agency\/calendar-photo\/east\/[0-9a-f]{64}-[0-9]+$/.test(x),
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(payload),
    /8ec055|example.test|local-draft/,
  );
  const refs = row.media.map((x) => x.split("/").at(-1));
  assert.deepEqual(
    refs.map((ref) => calendarPhoto(db, c, ref)),
    [b, a],
  );
  assert.equal(calendarPhoto(db, other, refs[0]), null);
  for (const alter of [
    (r) => r.clients.find((x) => x.id === "west").library.push(a),
    (r) => get(r, "east").posts[0].media.pop(),
    (r) => (get(r, "east").posts[0].archivedReview = true),
    (r) => (get(r, "east").posts[0].agencyOnly = true),
    (r) => (get(r, "east").posts[0].accounts = ["absent"]),
    (r) => (get(r, "east").matchState = "confirmed"),
  ]) {
    const changed = structuredClone(db);
    alter(changed);
    assert.equal(
      calendarPhoto(changed, get(changed, "east"), refs[1]),
      null,
      String(alter),
    );
  }
});

test("fully withheld posts keep the caption and count only their own unresolved local references", () => {
  const db = seed(),
    c = get(db, "east"),
    post = c.posts[0];
  const image = "/media/8ec055b4-4c0d-4329-937a-a8847a2f0fa1.jpg";
  c.library = [image, image];
  post.media = [image, "https://example.test/never", null];
  const row = heldCalendar(db, c, true).posts[0];
  assert.equal(row.caption, post.caption);
  assert.deepEqual(row.media, []);
  assert.equal(row.unavailable, 3);
  assert.equal(row.unverifiedLinks, 1);
  assert.doesNotMatch(JSON.stringify(row), /example.test|8ec055/);
  assert.deepEqual(heldCalendar(db, c, false).posts, []);
});

test("ambiguous posts and archives stay out, valid neighboring dates remain", () => {
  for (const change of [
    (p) => (p.agencyOnly = true),
    (p) => (p.archivedReview = true),
    (p) => p.accounts.push("absent"),
    (p) => (p.accounts[0] = "gone"),
    (p) => (p.historicalChannels[0] = "wrong"),
    (p) => {
      p.accounts.push("a2");
      p.historicalChannels.push("facebook");
    },
    (p) => {
      p.accounts.push("a1");
      p.historicalChannels.push("instagram");
    },
    (p, db) => get(db, "shared").posts.push({ ...p }),
    (p, db) =>
      get(db, "west").accounts.push({ ...get(db, "east").accounts[0] }),
    (p, db) => get(db, "west").profiles.push("p1"),
    (p, db) => get(db, "east").posts.push({ id: p.id }),
  ]) {
    const db = seed();
    const c = get(db, "east");
    change(c.posts[0], db);
    const rows = preview(db);
    assert.ok(!rows.some((x) => x.id === "remote1"), String(change));
    assert.ok(rows.some((x) => x.id === "remote2"));
  }
});

test("the nearest month is local, skips invalid dates, handles year boundaries and favors upcoming ties", () => {
  const db = seed(),
    rows = preview(db);
  assert.equal(nearestPostMonth(rows, "2027-03"), "2026-12");
  assert.equal(nearestPostMonth(rows, "2026-10"), "2026-11");
  assert.equal(
    nearestPostMonth(
      [{ when: "2026-12-25T23:59" }, { when: "2027-02-01T00:00" }],
      "2027-01",
    ),
    "2027-02",
  );
  assert.equal(
    nearestPostMonth([{ when: "2026-02-30T10:00" }, { when: null }], "2026-02"),
    "",
  );
  get(db, "east").posts[0].when = "2026-02-30T10:00";
  assert.equal(preview(db)[0].when, "");
});

test("dashboard client name opens a saved calendar, separate ownership task still opens review", () => {
  const db = seed();
  const rows = dashboardRows(clientSummary(db.clients), 14);
  const task = workQueue(rows, "all").find((x) => x.client.id === "east");
  const intent = queueIntent(
    task,
    0,
    { horizon: 14, filter: "priority" },
    false,
  );
  const action = freshQueueAction(get(db, "east"), intent);
  assert.equal(action.page, "Calendar");
  assert.equal(action.modal, "");
  assert.equal(workQueue(rows, "priority")[0].action.modal, "matches");
});

const staged = () => {
  const db = seed();
  return stageMatches(db, "east", {
    revision: matchReview(db, "east").revision,
    confirm: true,
    pairs: [
      { profile: "p1", workspace: "east" },
      { profile: "p2", workspace: "west" },
    ],
  });
};
function sync(before, alter = () => {}, after = () => {}, invites = new Set()) {
  const roster = matchingRoster();
  alter(roster);
  const db = structuredClone(before);
  db.clients = directory(roster, [], profileOwners(db), before.clients);
  db.profileLabels = roster.profiles.map(({ id, name }) => ({ id, name }));
  for (const c of db.clients) c.matchState = get(before, c.id)?.matchState;
  after(db);
  return refreshMatches(db, true, invites, before);
}
const rename = (r) => (r.accounts[0].displayName = "New display label");
test("only a previously verified identity survives a cosmetic display change at a successful sync", () => {
  const pending = staged();
  const before = sync(pending);
  const baseline = structuredClone(before);
  assert.equal(get(before, "east").matchState, "confirmed");
  const continued = sync(before, rename);
  assert.deepEqual(before, baseline);
  assert.notEqual(continued.matchSets[0].roster, before.matchSets[0].roster);
  assert.equal(get(refreshMatches(continued), "east").matchState, "confirmed");
  assert.equal(calendarCheck(continued, get(continued, "east")), null);
  assert.deepEqual(continued.matchSets[0].pairs, before.matchSets[0].pairs);
  assert.equal(get(sync(pending, rename), "east").matchState, "review");
  for (const alter of [
    (r) => (r.accounts[0].username = "changed"),
    (r) => (r.accounts[0].id = "different"),
    (r) => (r.accounts[1].status = "Reconnect"),
    (r) => (r.accounts[0].profileId = "p2"),
    (r) => (r.accounts[0].platform = "other"),
    (r) => (r.workspaces[0].name = "Renamed"),
    (r) => (r.profiles[1].name = "Different"),
  ]) {
    assert.equal(
      get(
        sync(before, (r) => {
          rename(r);
          alter(r);
        }),
        "east",
      ).matchState,
      "review",
      String(alter),
    );
  }
  for (const alter of [
    (x) => x.profileHistory.pop(),
    (x) => x.profileHistory.push(x.profileHistory[0]),
    (x) => (get(x, "west").link = { token: "expired", expires: 0 }),
    (x) => (get(x, "east").connectUrl = "https://example.test"),
    (x) => (x.audienceHolds = ["east"]),
    (x) => (x.matchSets[0].confirmedAt = null),
  ]) {
    const old = structuredClone(before);
    alter(old);
    assert.equal(
      get(sync(old, rename), "east").matchState,
      "review",
      String(alter),
    );
  }
  assert.equal(
    get(
      sync(before, rename, (x) => (x.audienceHolds = ["west"])),
      "east",
    ).matchState,
    "review",
  );
  assert.equal(
    get(sync(before, rename, undefined, new Set(["p2"])), "east").matchState,
    "review",
  );
});
