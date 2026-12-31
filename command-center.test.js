import test from "node:test";
import assert from "node:assert/strict";
import { commandCenter, healthRef, accountHealth } from "./account-health.js";
import { commandSnapshot } from "./client/command.js";
import {
  agencyOverview,
  workQueue,
  taskCount,
  queueIntent,
  freshQueueAction,
  currentQueueAction,
} from "./client/dashboard.js";
import { initial } from "./initial.js";
import { refreshMatches } from "./profile-matches.js";
import { matchingRoster } from "./fixtures/matching.mjs";

const now = new Date("2027-03-13T15:00:00Z");
const post = (status, when = "2027-03-14T15:00", extra = {}) => ({
  id: "private-post",
  status,
  when,
  accounts: [],
  media: [],
  caption: "private-caption",
  ...extra,
});
const waiting = (h) =>
  post("In review", "2027-03-16T10:00", {
    reviewRequestedAt: new Date(+now - h * 36e5).toISOString(),
  });
const steady = () => [post("Scheduled"), post("Scheduled", "2027-04-20T15:00")];
const client = (i, posts = steady()) => ({
  id: "private-client-" + i,
  workspace: "business-" + i,
  name: "Business " + i,
  zone: "America/New_York",
  profiles: ["private-p" + i],
  accounts: [
    {
      id: "private-a" + i,
      platform: "facebook",
      status: "connected",
      profileId: "private-p" + i,
    },
  ],
  posts,
});
const roster = (clients) => ({
  agency: true,
  clients: clients
    .filter((c) => !c.agencyOnly && !c.demo)
    .map(({ id, name }) => ({ id, name, healthRef: healthRef(id) }))
    .reverse(),
});
function dashboard(clients, horizon = 14) {
  const data = commandCenter({ clients }, now);
  const { items } = commandSnapshot(data, roster(clients));
  return agencyOverview(items, horizon);
}
test("100 clients: count overlapping work once per client and action, never as posting or approval volume", () => {
  const clients = Array.from({ length: 100 }, (_, i) => client(i));
  clients[0].matchState = "pending";
  clients[0].posts.push(waiting(80), post("Failed"));
  clients[1].posts = [
    post("Failed"),
    post("Partial"),
    post("Approved"),
    waiting(60),
    waiting(70),
    post("Changes requested"),
  ];
  clients[2].posts = [...steady(), waiting(3)];
  clients[3].posts = [post("Scheduled")];
  clients[4].posts = [post("Scheduled", "2027-03-13T08:00")];
  clients[5].posts = [
    post("Scheduled", "2027-03-15T15:00", { agencyOnly: true }),
  ];
  clients[6].posts[0].media = ["/media/unverified.jpg"];
  clients[7].accounts.push({
    id: "private-paused",
    platform: "instagram",
    profileId: clients[7].profiles[0],
    status: "Paused",
  });
  const before = structuredClone(clients);
  const data = dashboard(clients);
  assert.deepEqual(clients, before);
  const get = (key) => workQueue(data.rows, key);
  assert.deepEqual(
    get("priority").map((x) => x.client.id),
    [0, 1, 4, 5, 7, 6, 3].map((i) => clients[i].id),
  );
  assert.deepEqual(
    get("approvals").map((r) => r.key),
    ["approved", "review"],
  );
  assert.equal(get("review").length, 2);
  assert.equal(data.review, 3);
  assert.equal(data.overdue, 2);
  assert.equal(data.issues, 2);
  assert.equal(get("issues").length, 1);
  assert.equal(get("matches")[0].client.schedule, undefined);
  assert.equal(get("matches")[0].client.counts, undefined);
  assert.deepEqual(
    get("risks").map((x) => x.key),
    ["empty", "ending"],
  );
  assert.deepEqual(get("priority")[1].needs, [
    "issues",
    "approved",
    "overdue",
    "revisions",
    "empty",
  ]);
  assert.equal(taskCount(get("priority")), 12);
  assert.equal(workQueue(data.rows, "approvals", "Business 2").length, 1);
  assert.equal(
    get("priority").some((r) => r.client.id === clients[2].id),
    false,
  );
  assert.equal(get("connections")[0].reason, "Check account status");
  assert.match(
    get("diagnostics").find((r) => r.client.id === clients[6].id).reason,
    /unverified library/,
  );
  const payload = commandCenter({ clients }, now);
  assert.doesNotMatch(
    JSON.stringify(payload),
    /private-|unverified.jpg|https?:/,
  );
  assert.equal(payload.rows[0].summary, undefined);
  assert.ok(accountHealth({ clients }, now).rows.every((r) => !r.summary));
});
test("a fixed Health gap never becomes a second action or overrides a different local horizon", () => {
  const c = client(8, [
    post("Scheduled", "2027-03-29T09:00"),
    post("Scheduled", "2027-04-20T10:00"),
  ]);
  const b = client(9, [post("Scheduled", "2027-03-20T00:00")]);
  const db = { clients: [c, b] };
  assert.ok(accountHealth(db, now).rows[0].issues.includes("gap"));
  assert.deepEqual(
    workQueue(dashboard(db.clients, 7).rows, "risks").map((r) => r.key),
    ["empty", "empty"],
  );
  const mid = dashboard(db.clients);
  assert.deepEqual(
    workQueue(mid.rows, "risks").map((r) => r.key),
    ["empty", "ending"],
  );
  assert.equal(taskCount(workQueue(mid.rows, "priority")), 2);
  assert.deepEqual(
    workQueue(dashboard(db.clients, 30).rows, "priority").map((r) => r.key),
    ["ending"],
  );
});
test("command projections join only complete authorized rosters and group members by opaque reference", () => {
  const db = refreshMatches(initial(matchingRoster(), []));
  const data = commandCenter(db, now),
    r = roster(db.clients);
  const { snapshot, items } = commandSnapshot(data, r);
  assert.equal(data.review.length, 1);
  assert.equal(items.length, 2);
  assert.equal(
    workQueue(agencyOverview(items, 14).rows, "matches", "LLC").length,
    1,
  );
  assert.equal(snapshot.review[0].length, 2);
  assert.deepEqual(
    snapshot.review[0].map((ref) => snapshot.ids.get(ref)).sort(),
    ["east", "west"],
  );
  for (const patch of [
    { agency: false },
    { preview: true },
    { readOnly: true },
  ])
    assert.throws(() => commandSnapshot(data, { ...r, ...patch }), {
      status: 403,
    });
  for (const change of [
    (d, r) => r.clients.pop(),
    (d, r) => r.clients.push(r.clients[0]),
    (d, r) => (r.clients[1].id = r.clients[0].id),
    (d) => d.rows.pop(),
    (d) => d.rows.push(d.rows[0]),
    (d) => (d.rows[0].summary = {}),
    (d) => d.review.push([]),
    (d) => d.pending.push(d.review[0]),
    (d) => d.review[0].push("unknown"),
  ]) {
    const [altered, rosterCopy] = structuredClone([data, r]);
    change(altered, rosterCopy);
    assert.throws(
      () => commandSnapshot(altered, rosterCopy),
      /Client list changed/,
    );
  }
});
test("actions recheck grouped priority, current ownership, exact identity and horizon on the selected saved row", () => {
  const c = client(1, [...steady(), waiting(1)]),
    other = client(2);
  c.name = other.name = "North";
  const clients = [c, other];
  const current = () => commandCenter({ clients }, now, c).rows[0];
  const choice = (filter) =>
    queueIntent(
      workQueue(dashboard(clients).rows, filter)[0],
      0,
      { day: null, horizon: 14, filter },
      true,
    );
  const review = choice("approvals");
  assert.match(review.name, /Workspace/);
  assert.equal(freshQueueAction(c, review, now, current()).filter, "In review");
  c.posts.push(post("Approved"));
  assert.equal(freshQueueAction(c, review, now, current()), null);
  assert.equal(freshQueueAction(c, review, now), null);
  c.posts = [];
  const plan = choice("priority");
  assert.equal(freshQueueAction(c, plan, now, current()).modal, "month");
  assert.equal(
    freshQueueAction(c, plan, new Date("2027-03-14T12:00:00Z"), current()),
    null,
  );
  other.accounts[0].id = c.accounts[0].id;
  assert.equal(freshQueueAction(c, plan, now, current()), null);
  const held = choice("priority");
  assert.equal(held.page, "Calendar");
  assert.equal(dashboard(clients).connected, 0);
  c.matchState = "review";
  assert.equal(freshQueueAction(c, held, now, current()), null);
  delete c.matchState;
  delete c.name;
  other.accounts[0].id = "restored";
  const unnamed = choice("priority");
  assert.equal(unnamed.name, "Unnamed workspace");
  assert.equal(freshQueueAction(c, unnamed, now, current()).page, "Calendar");
  c.name = "Changed";
  assert.equal(freshQueueAction(c, unnamed, now, current()), null);
});
test("a delayed slot and a review reaching 48 hours are rechecked without a change of local day", () => {
  const c = client(9, [post("Scheduled", "2027-03-13T10:30"), waiting(47)]);
  const rows = dashboard([c]).rows;
  const [row] = commandCenter({ clients: [c] }, now).rows;
  const after = new Date("2027-03-13T16:01:00Z");
  for (const filter of ["risks", "scheduled", "approvals"]) {
    const day = filter === "scheduled" ? 0 : null;
    const entry = workQueue(rows, filter, "", day)[0];
    const intent = queueIntent(entry, 0, { day, horizon: 14, filter }, true);
    assert.ok(freshQueueAction(c, intent, now, row), filter);
    assert.equal(freshQueueAction(c, intent, after, row), null, filter);
  }
});
test("a later dashboard refresh preserves unchanged clicks but vetoes older, displaced work", () => {
  const c = client(7, []),
    db = { clients: [c] };
  const latest = () => dashboard([c]).rows[0].client;
  const plan = queueIntent(
    workQueue(dashboard([c]).rows, "priority")[0],
    0,
    { horizon: 14, day: null, filter: "priority" },
    true,
  );
  const reply = structuredClone(c),
    [previous] = commandCenter(db, now).rows;
  assert.equal(currentQueueAction(latest(), plan).modal, "month");
  assert.equal(currentQueueAction(undefined, plan), null);
  c.matchState = "review";
  assert.equal(freshQueueAction(reply, plan, now, previous).modal, "month");
  assert.equal(currentQueueAction(latest(), plan), null);
  delete c.matchState;
  c.accounts[0].status = "Reconnect";
  const manage = queueIntent(
    workQueue(dashboard([c]).rows, "connections")[0],
    0,
    { horizon: 14, day: null, filter: "connections" },
    true,
  );
  assert.equal(currentQueueAction(latest(), manage).page, "Social accounts");
  c.accounts[0].profileId = "other";
  assert.equal(currentQueueAction(latest(), manage), null);
});
test("a calendar link cannot reinstate an unrestricted workspace; a changed issue filter cannot display stale posts", () => {
  const c = client(8, [post("Failed")]),
    db = { clients: [c] };
  c.matchState = "confirmed";
  const latest = () => dashboard([c]).rows[0].client;
  const intent = (key) =>
    queueIntent(
      workQueue(dashboard([c]).rows, key)[0],
      0,
      { horizon: 14, filter: key, day: null },
      true,
    );
  const name = intent("all"),
    issue = intent("issues");
  const before = structuredClone(c),
    [row] = commandCenter(db, now).rows;
  assert.equal(currentQueueAction(latest(), name).page, "Calendar");
  assert.deepEqual(currentQueueAction(latest(), issue).filter, ["Failed"]);
  c.posts[0].status = "Partial";
  assert.equal(currentQueueAction(latest(), issue), null);
  assert.equal(
    freshQueueAction(c, issue, now, commandCenter(db, now).rows[0]),
    null,
  );
  c.matchState = "review";
  assert.equal(freshQueueAction(before, name, now, row).page, "Calendar");
  assert.equal(currentQueueAction(latest(), name), null);
  assert.equal(
    freshQueueAction(c, name, now, commandCenter(db, now).rows[0]),
    null,
  );
  assert.equal(
    currentQueueAction(
      {
        ...latest(),
        matchState: "confirmed",
        health: { ...latest().health, assignment: "replaced" },
      },
      name,
    ),
    null,
  );
});
test("match actions reject a different saved decision or state, even at the same destination", () => {
  const db = refreshMatches(initial(matchingRoster(), [])),
    c = db.clients.find((c) => c.id === "east");
  const selected = () => commandCenter(db, now, c).rows[0];
  const task = (kind = "matches") => {
    const { items } = commandSnapshot(
      commandCenter(db, now),
      roster(db.clients),
    );
    const item = workQueue(agencyOverview(items, 14).rows, kind).find(
      (x) => x.client.id === c.id,
    );
    return queueIntent(
      item,
      0,
      { horizon: 14, day: null, filter: "matches" },
      true,
    );
  };
  const review = task();
  assert.equal(freshQueueAction(c, review, now, selected()).modal, "matches");
  c.matchState = "pending";
  db.matchSets[0].state = "pending";
  assert.equal(freshQueueAction(c, review, now, selected()), null);
  const saved = task(),
    calendar = task("all");
  assert.equal(freshQueueAction(c, calendar, now, selected()).page, "Calendar");
  db.matchSets[0].confirmedAt = "replacement";
  assert.equal(freshQueueAction(c, calendar, now, selected()), null);
  assert.equal(freshQueueAction(c, saved, now, selected()), null);
  c.matchState = "review";
  assert.equal(freshQueueAction(c, saved, now, selected()), null);
});
test("undated drafts do not inflate missing dates, health-only exceptions cannot stale-open planners", () => {
  const c = client(4, []),
    clients = [c];
  const plan = queueIntent(
    workQueue(dashboard(clients).rows, "priority")[0],
    0,
    { horizon: 14, day: null, filter: "priority" },
    true,
  );
  c.posts.push(
    post("Published", ""),
    ...Array.from({ length: 20 }, () => post("Draft", "")),
  );
  const [row] = commandCenter({ clients }, now).rows;
  assert.equal(row.undated, 1);
  assert.equal(freshQueueAction(c, plan, now, row), null);
  assert.equal(
    workQueue(dashboard(clients).rows, "priority")[0].reason,
    "1 undated post",
  );
});
