import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Script } from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import {
  clientSummary,
  horizons,
  canPlanMonth,
  nextAction,
} from "./client/summary.js";
import {
  agencyOverview,
  workQueue,
  taskCount,
  queueIntent,
  freshQueueAction,
  queueDestination,
} from "./client/dashboard.js";
import {
  needsFollowUp,
  followUpFilter,
  workspaceAccess,
} from "./client/approvals.js";

const now = new Date("2027-03-13T15:00Z");
const scheduled = (when) => ({ status: "Scheduled", when });
const client = (name, posts = [], extra = {}) => ({
  name,
  id: name,
  zone: "America/New_York",
  profiles: [],
  accounts: [{ id: "a", platform: "facebook", status: "connected" }],
  posts,
  ...extra,
});

test("local-day buckets match cumulative windows at both DST transitions", () => {
  const x = client(
    "Spring",
    [
      "2027-03-13T09:59",
      "2027-03-13T11:00",
      "2027-03-13T12:00",
      "2027-03-14T02:30",
      "2027-03-15T00:01",
      "2027-03-19T23:59",
      "2027-03-20T00:00",
      "2027-03-27T00:00",
      "2027-04-12T00:00",
    ].map(scheduled),
  );
  const summary = clientSummary([x], now);
  assert.equal(summary[0].schedule.unverified, 2);
  assert.equal(summary[0].schedule.daily.length, 30);
  assert.deepEqual(
    summary[0].schedule.daily.slice(0, 8),
    [2, 0, 1, 0, 0, 0, 1, 1],
  );
  for (const [i, window] of horizons.entries()) {
    const data = agencyOverview(summary, window);
    assert.equal(data.scheduled, [4, 5, 6][i]);
    assert.equal(
      data.scheduled,
      data.days.reduce((a, b) => a + b, 0),
    );
    assert.equal(data.groups.check, 1);
    assert.equal(data.groups.ending, 0);
  }
  const fall = clientSummary(
    [
      client(
        "Fall",
        ["2027-11-07T01:30", "2027-11-07T23:30", "2027-11-08T00:15"].map(
          scheduled,
        ),
      ),
    ],
    new Date("2027-11-06T15:00Z"),
  )[0];
  assert.equal(fall.schedule.unverified, 1);
  assert.deepEqual(fall.schedule.daily.slice(0, 3), [0, 1, 1]);
});

test("mixed local dates use relative offsets and open the matching month for each client", () => {
  const items = clientSummary(
    [
      client("West", [scheduled("2026-12-31T19:00")]),
      client(
        "East",
        [scheduled("2027-01-01T14:00"), scheduled("2027-01-01T15:00")],
        { zone: "Asia/Tokyo" },
      ),
      client("No date", [], { zone: "Not/A_Zone" }),
      client("Gap", [scheduled("2027-01-08T10:00")]),
      client("Next", [
        scheduled("2027-01-01T11:00"),
        scheduled("2027-01-20T11:00"),
      ]),
    ],
    new Date("2026-12-31T23:30Z"),
  );
  const data = agencyOverview(items, 7);
  assert.equal(data.start, null);
  assert.deepEqual(data.groups, {
    continuing: 1,
    ending: 2,
    empty: 1,
    check: 1,
  });
  assert.equal(data.withPosts, 3);
  assert.deepEqual(
    workQueue(data.rows, "scheduled", "", 0).map((x) => [
      x.client.name,
      x.count,
      x.date,
    ]),
    [
      ["East", 2, "2027-01-01"],
      ["West", 1, "2026-12-31"],
    ],
  );
  assert.equal(workQueue(data.rows, "scheduled", "", 1)[0].date, "2027-01-01");
  assert.equal(workQueue(data.rows, "check")[0].action.page, "Settings");
  assert.equal(workQueue(data.rows, "empty")[0].date, "2026-12-31");
  const plan = workQueue(data.rows, "ending", " WESt ")[0];
  assert.equal(plan.date, "2027-01-01");
  assert.equal(plan.action.modal, "month");
  assert.equal(workQueue(data.rows, "continuing")[0].date, "2027-01-01");
});

test("one priority per client, distinct actions per issue, without double counting or leaking content", () => {
  const review = (hours) => ({
    status: "In review",
    reviewRequestedAt:
      hours == null
        ? undefined
        : new Date(+now - hours * 3600000).toISOString(),
  });
  const privateValue = "not-in-aggregates";
  const posts = [
    review(48),
    review(47.99),
    review(null),
    review(-1),
    { ...review(72), agencyOnly: true },
    { status: "Partial" },
    {
      status: "Failed",
      caption: privateValue,
      media: [privateValue],
      note: privateValue,
    },
    { status: "Changes requested" },
    { status: "Approved", caption: "Final" },
    { status: "Draft" },
    { status: "Failed", remote: true, accounts: ["removed"] },
  ];
  const list = [
    client("Multiple", posts, {
      accounts: [],
      link: { token: privateValue },
      reviewerLink: { token: privateValue },
      connectLink: { token: privateValue },
      library: [privateValue],
    }),
    client("Other", [{ status: "Failed" }]),
    client("Demo", posts, { demo: true }),
    client("Archive", posts, { agencyOnly: true }),
  ];
  const copy = structuredClone(list);
  const summaries = clientSummary(list, now);
  assert.ok(!JSON.stringify(summaries).includes(privateValue));
  const before = structuredClone(summaries);
  const data = agencyOverview(summaries, 14);
  assert.equal(data.rows.length, 2);
  assert.equal(data.review, 4);
  assert.equal(data.overdue, 1);
  assert.equal(data.issues, 3);
  assert.equal(data.connected, 1);
  assert.deepEqual(
    posts.filter((post) => needsFollowUp(post, +now)),
    [posts[0]],
  );
  const queue = workQueue(data.rows, "priority");
  assert.deepEqual(
    queue.map((r) => r.client.name),
    ["Multiple", "Other"],
  );
  assert.deepEqual(queue[0].action.filter, ["Failed", "Partial"]);
  assert.equal(
    workQueue(data.rows, "overdue")[0].action.filter,
    followUpFilter,
  );
  assert.equal(workQueue(data.rows, "review")[0].action.filter, "In review");
  assert.equal(
    workQueue(data.rows, "revisions")[0].action.filter,
    "Changes requested",
  );
  assert.equal(workQueue(data.rows, "approved")[0].action.filter, "Approved");
  assert.equal(workQueue(data.rows, "drafts")[0].action.filter, "Draft");
  assert.equal(
    workQueue(data.rows, "connections")[0].action.page,
    "Social accounts",
  );
  assert.equal(workQueue(data.rows, "empty").length, 2);
  assert.deepEqual(workQueue(data.rows, "issues", "missing"), []);
  assert.deepEqual(list, copy);
  assert.deepEqual(summaries, before);
});

test("100-client portfolio keeps the normal queue clear and exposes reconnects independently", () => {
  const clients = Array.from({ length: 100 }, (_, i) =>
    client("Studio " + i, [
      scheduled("2027-03-15T12:00"),
      scheduled("2027-04-15T10:00"),
    ]),
  );
  clients[12].accounts.push({ platform: "instagram", status: "Reconnect" });
  clients[19].accounts = [];
  const data = agencyOverview(clientSummary(clients, now), 30);
  assert.equal(data.connected, 99);
  assert.equal(data.groups.continuing, 100);
  assert.equal(data.days[2], 100);
  assert.equal(workQueue(data.rows, "priority").length, 2);
  assert.equal(workQueue(data.rows, "connections").length, 2);
  assert.equal(workQueue(data.rows, "all").length, 100);
  assert.deepEqual(agencyOverview([], 7).days, Array(7).fill(0));
});

const queued = (clients, horizon = 14) =>
  agencyOverview(clientSummary(clients, now), horizon);
const waiting = (hours) => ({
  status: "In review",
  reviewRequestedAt: new Date(+now - hours * 3600000).toISOString(),
});
test("daily ranking is stable for a 100-client roster, with overlapping tasks and separate client counts", () => {
  const steady = [scheduled("2027-03-20T12:00"), scheduled("2027-04-19T14:00")];
  const roster = Array.from({ length: 100 }, (_, i) =>
    client("Studio " + i, steady),
  );
  roster[0] = client("Paused", [...steady, waiting(50), { status: "Failed" }], {
    matchState: "pending",
  });
  roster[1] = client("Several", [
    waiting(70),
    { status: "Failed" },
    { status: "Partial" },
    { status: "Changes requested" },
    { status: "Draft" },
    { status: "Approved" },
  ]);
  roster[2] = client("Bad date", [scheduled("missing")]);
  roster[3] = client("Offline", steady, { accounts: [] });
  roster[4] = client("Fix approval", [...steady, { status: "Approved" }]);
  roster[5] = client("Older", [...steady, waiting(95)]);
  roster[6] = client("Younger", [...steady, waiting(72), waiting(48)]);
  roster[7] = client("Twin", [], { id: "twin-z" });
  roster[8] = client("Twin", [], { id: "twin-a" });
  roster[9] = client("No date", [...steady, { status: "In review" }]);
  const result = queued(roster);
  const daily = workQueue(result.rows, "priority");
  assert.deepEqual(
    daily.map((r) => r.client.id),
    [
      "Paused",
      "Several",
      "Bad date",
      "Offline",
      "Fix approval",
      "Older",
      "Younger",
      "twin-a",
      "twin-z",
    ],
  );
  assert.deepEqual(
    workQueue(queued([...roster].reverse()).rows, "priority"),
    daily,
  );
  assert.deepEqual(daily[0].needs, ["matches"]);
  assert.deepEqual(daily[1].needs, [
    "issues",
    "approved",
    "overdue",
    "revisions",
    "empty",
  ]);
  assert.equal(taskCount(daily), 13);
  assert.equal(result.issues, 2);
  assert.equal(result.overdue, 4);
  assert.equal(result.groups.matches, 1);
  assert.equal(
    result.days.reduce((n, k) => n + k, 0),
    // Exclude the hold, overlap, invalid date and two gaps.
    100 - 5,
  );
  assert.equal(workQueue(result.rows, "matches").length, 1);
  assert.equal(workQueue(result.rows, "empty").length, 3);
  assert.equal(workQueue(result.rows, "review").length, 4);
  assert.equal(
    workQueue(result.rows, "overdue", "Several")[0].action.filter,
    followUpFilter,
  );
  assert.equal(
    workQueue(result.rows, "scheduled").some((r) => r.client.id === "Paused"),
    false,
  );
  assert.equal(workQueue(result.rows, "all").length, 100);
});

test("primary choices recheck rank, destination, identity and local day; secondary actions keep operator intent", () => {
  const c = client("Real");
  const view = { horizon: 14, filter: "priority", day: null };
  const from = (c, key = "priority") => workQueue(queued([c]).rows, key)[0];
  const original = from(c);
  const primary = queueIntent(original, 0, view, true);
  assert.equal(freshQueueAction(c, primary, now).modal, "month");
  assert.equal(queueDestination(original.action, true).modal, "");
  assert.equal(queueDestination(original.action, false).modal, "month");
  const failed = { ...c, posts: [{ status: "Failed" }] };
  assert.equal(freshQueueAction(failed, primary, now), null);
  const alternative = queueIntent(from(failed, "empty"), 0, view, false);
  assert.equal(freshQueueAction(failed, alternative, now).modal, "month");
  assert.equal(
    freshQueueAction(
      failed,
      queueIntent(original, 0, { ...view, filter: "empty" }, true),
      now,
    ).modal,
    "month",
  );
  for (const changed of [
    null,
    { ...c, id: "different" },
    { ...c, name: "Different" },
    { ...c, matchState: "review" },
    { ...c, demo: true },
    { ...c, agencyOnly: true },
    { ...c, posts: [scheduled("2027-03-14T10:00")] },
  ])
    assert.equal(freshQueueAction(changed, primary, now), null);
  assert.equal(
    freshQueueAction(c, primary, new Date("2027-03-14T13:15Z")),
    null,
  );
  const unchecked = client("Bad", [scheduled("bad")]);
  const check = queueIntent(from(unchecked), 0, view, true);
  assert.equal(check.page, "All posts");
  assert.equal(
    freshQueueAction({ ...unchecked, zone: "not-a-zone" }, check, now),
    null,
  );
});
test("calendar, directory, generator and dashboard share read-only and held planner eligibility", () => {
  const view = { agency: true, readOnly: true };
  const [x] = clientSummary([client("Gap", [], { services: "Training" })], now);
  assert.deepEqual(nextAction(x, 14, view), ["Open calendar", "Calendar"]);
  assert.equal(canPlanMonth(view, x), false);
  assert.equal(canPlanMonth(view, { ...x, demo: true }), true);
  assert.equal(canPlanMonth({ agency: false }, x), false);
  assert.equal(canPlanMonth({ agency: true }, x), true);
  assert.equal(
    canPlanMonth({ agency: true }, { ...x, agencyOnly: true }),
    false,
  );
  for (const matchState of ["review", "pending", "unassigned"]) {
    assert.equal(canPlanMonth({ agency: true }, { ...x, matchState }), false);
    assert.deepEqual(nextAction({ ...x, matchState }, 14, view), [
      "View hold",
      "Calendar",
    ]);
  }
});

test("daily tasks follow stored status changes, never treating a click as completion", () => {
  const c = client("Statuses", [
    scheduled("2027-03-19T12:00"),
    scheduled("2027-04-19T12:00"),
  ]);
  const taskKeys = () => queued([c]).rows[0].needs;
  const draft = {
    status: "Draft",
    when: "2027-03-17T12:00",
    caption: "Ready",
    accounts: ["a"],
  };
  c.posts.push(draft);
  assert.deepEqual(taskKeys(), []);
  Object.assign(draft, waiting(48));
  assert.deepEqual(taskKeys(), ["overdue"]);
  const task = workQueue(queued([c]).rows, "overdue")[0];
  const intent = queueIntent(
    task,
    0,
    { horizon: 14, day: null, filter: "overdue" },
    true,
  );
  assert.equal(freshQueueAction(c, intent, now).page, "Approvals");
  assert.deepEqual(taskKeys(), ["overdue"]);
  draft.status = "Changes requested";
  assert.deepEqual(taskKeys(), ["revisions"]);
  assert.equal(freshQueueAction(c, intent, now), null);
  Object.assign(draft, waiting(1));
  assert.deepEqual(taskKeys(), []);
  draft.status = "Approved";
  assert.deepEqual(taskKeys(), ["approved"]);
  draft.status = "Scheduled";
  assert.deepEqual(taskKeys(), []);
});

test("scoped and malformed access links never become agency navigation", () => {
  assert.deepEqual(workspaceAccess(""), {});
  assert.deepEqual(workspaceAccess("#client=abcd1234"), { client: "abcd1234" });
  assert.deepEqual(workspaceAccess("#tab=x&connect=5678"), { connect: "5678" });
  for (const hash of [
    "#client=",
    "#connect=!!",
    "#client=abc&connect=def",
    "#client=abcd!",
    "#client=abc&client=def",
  ])
    assert.deepEqual(workspaceAccess(hash), { invalid: true });
});

test("standalone bundles isolate minified names and retain agency vs practice landing pages", async (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "sdm-portable-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, body) => fs.writeFileSync(path.join(dir, name), body);
  fs.mkdirSync(path.join(dir, "dist/assets"), { recursive: true });
  fs.mkdirSync(path.join(dir, "private"));
  write("dist/mark.svg", "<svg/>");
  fs.mkdirSync(path.join(dir, "dist/bakery"));
  const { sampleDemo } = await import("./demo.js");
  for (const file of sampleDemo().posts.flatMap((p) => p.media))
    write("dist" + file, "demo");
  write("dist/assets/app-test.css", "body{}");
  write("dist/assets/app-test.js", "var el = 42;");
  write("private/brands.json", "[]");
  write(
    "private/import.json",
    JSON.stringify({
      posts: [],
      postCount: 0,
      accounts: [],
      profiles: [{ id: "secret-profile", name: "Synthetic" }],
      workspaces: [
        { id: "w", name: "Synthetic" },
        { id: "w2", name: "Synthetic LLC" },
      ],
    }),
  );
  for (const agency of [false, true]) {
    execFileSync(
      process.execPath,
      [path.resolve("portable-build.mjs"), ...(agency ? ["--agency"] : [])],
      { cwd: dir, env: { TZ: "UTC" } },
    );
    const html = fs.readFileSync(
      path.join(dir, agency ? "private/SDM-Social.html" : "index.html"),
      "utf8",
    );
    const body = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    assert.doesNotThrow(() => new Script(body));
    const data = html.match(
      /<script id="sdm-data" type="application\/json">([\s\S]*?)<\/script>/,
    )[1];
    const state = JSON.parse(
      agency ? gunzipSync(Buffer.from(data, "base64")).toString() : data,
    );
    assert.equal(state.page, agency ? "Dashboard" : "Calendar");
    assert.equal(!!state.demo, !agency);
    if (agency) {
      assert.deepEqual(
        state.clients.map((c) => c.matchState),
        ["review", "review"],
      );
      assert.doesNotMatch(
        JSON.stringify(state),
        /secret-profile|profileHistory|matchSets/,
      );
      const daily = workQueue(queued(state.clients).rows, "priority");
      assert.deepEqual(
        daily.map((r) => r.key),
        ["matches", "matches"],
      );
      globalThis.document = { getElementById: () => null };
      const { portableRequest } = await import("./client/portable.js").finally(
        () => delete globalThis.document,
      );
      for (const path of ["/api/change/c0", "/api/media/c0"])
        await assert.rejects(
          portableRequest(
            path,
            { action: "brand", input: { services: "edited" } },
            state,
          ),
          /profile ownership/,
        );
    }
    if (!agency)
      assert.match(state.assets["/bakery/1.webp"], /^data:image\/webp;base64,/);
  }
  // A new shared chunk must fail at export, not produce an unopenable file.
  write("dist/assets/app-test.js", 'import "./other.js";');
  assert.throws(
    () =>
      execFileSync(process.execPath, [path.resolve("portable-build.mjs")], {
        cwd: dir,
        env: { TZ: "UTC" },
        stdio: "pipe",
      }),
    /import statement outside a module/,
  );
});
