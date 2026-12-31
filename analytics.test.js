import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  analyticsSnapshot,
  reportRows,
  portfolio,
  reportPeriod,
} from "./client/analytics.js";
import {
  reportDocument,
  reportAdvice,
  syncLabel,
} from "./client/report-file.js";
import { testApi } from "./fixtures/isolated-api.mjs";
import { directory, fromRemote } from "./providers.js";

const month = "2026-11";
const at = new Date("2026-12-01T06:00:00Z");
const post = (
  status = "Published",
  when = "2026-11-01T01:30",
  fields = {},
) => ({ status, when, accounts: ["a"], caption: "private-copy", ...fields });
const example = (id = "one", posts = [post()], extra = {}) => ({
  id,
  name: "Aurora",
  profiles: ["p"],
  zone: "America/New_York",
  link: { token: "linkonly", expires: Date.now() + 60000 },
  reviewerLink: { token: "reviewonly", expires: Date.now() + 60000 },
  accounts: [
    { id: "a", platform: "instagram" },
    { id: "b", platform: "instagram" },
    { id: "c", platform: "facebook", status: "Reconnect" },
  ],
  creativeKit: {
    primary: "#294412",
    accent: "#77ee11",
    font: "serif",
    limit: 371,
    logo: "private-logo",
  },
  notes: "personal-note",
  posts,
  ...extra,
});
const single = (c) =>
  analyticsSnapshot(
    { clients: [c], postsSyncedAt: at.toISOString() },
    month,
    c.id,
    at,
  );

test("publishing counts use stored local days (including a repeated hour), separate status buckets, and ignore hidden history", () => {
  const posts = [
    post("Published", "2026-10-31T23:59"),
    post("Published", "2026-11-01T00:00", {
      accounts: ["a", "b", "c"],
      remote: true,
    }),
    post(),
    post("Published", "2026-11-30T23:59"),
    post("Published", "2026-12-01T00:00"),
    post("Partial"),
    post("Failed"),
    post("Publishing"),
    post("Scheduled"),
    post("In review"),
    post("Cancelled"),
    post("unrecognized"),
    post("Published", "2026-11-31T03:20"),
    post("Draft", ""),
    post("Failed", "2026-11-10T25:00"),
    post("Published", undefined, { remote: true, accounts: ["unknown"] }),
    post("Failed", undefined, { agencyOnly: true }),
  ];
  const { report: r } = single(example("one", posts));
  assert.equal(r.total, 10);
  assert.equal(r.published, 3);
  assert.equal(r.previous, 1);
  assert.equal(r.delta, 2);
  assert.equal(r.days, 2);
  assert.equal(r.daily[0], 2);
  assert.equal(r.daily.at(-1), 1);
  assert.equal(r.daily.length, 30);
  assert.equal(r.counts.Other, 1);
  assert.equal(r.issues, 2);
  assert.equal(r.counts.Failed, 1);
  assert.equal(r.counts.Partial, 1);
  assert.equal(r.undated, 3);
  assert.deepEqual(r.networks, [
    ["Instagram", 3],
    ["Facebook", 1],
  ]);
  assert.equal(
    Object.values(r.counts).reduce((a, b) => a + b, 0),
    r.total,
  );
  assert.match(reportAdvice(r), /partial/);
  assert.equal(reportPeriod("2028-02").days, 29);
  assert.equal(reportPeriod("2027-01").prior, "2026-12");
});

test("remote timestamps are localized once, channel counts represent targeted networks rather than delivery", () => {
  const c = example();
  c.posts = fromRemote(c, [
    {
      id: "z1",
      status: "published",
      scheduledFor: "2026-12-01T03:00Z",
      updatedAt: "2026-12-02T12:30Z",
      platforms: [
        { accountId: "a", profileId: "p", platform: "instagram" },
        { accountId: "c", profileId: "p", platform: "facebook" },
      ],
    },
  ]);
  assert.equal(c.posts[0].when, "2026-11-30T22:00");
  const { report } = single(c);
  assert.equal(report.published, 1);
  assert.equal(report.networks.length, 2);
  assert.equal(report.daily.at(-1), 1);
});

test("completion checks use the client's local month. Never rank an incomplete month as a decline", () => {
  const prior = post("Published", "2026-10-31T09:30");
  const clients = ["America/New_York", "America/Phoenix", "Unknown"].map(
    (zone, i) => example(String(i), [prior], { zone, name: "Cafe " + i }),
  );
  const { rows } = analyticsSnapshot(
    { clients, postsSyncedAt: at.toISOString() },
    month,
    undefined,
    at,
  );
  assert.deepEqual(
    rows.map((r) => r.delta),
    [-1, null, null],
  );
  assert.equal(reportRows(rows, { filter: "lower" }).length, 1);
  assert.equal(rows[2].zone, null);
  assert.equal(portfolio(rows).complete, false);
});

test("stale, missing, future or workspace-only sync times do not manufacture declines", () => {
  const clients = [
    example("one", [post("Published", "2026-10-21T11:00")]),
    example("two", [], { name: "Market" }),
  ];
  for (const postsSyncedAt of [
    undefined,
    "invalid",
    "2026-11-29T12:00Z",
    "2027-01-01T00:00Z",
    "2026-12-01T04:59:59Z",
  ]) {
    const db = { clients, postsSyncedAt, syncedAt: at.toISOString() };
    const { rows } = analyticsSnapshot(db, month, undefined, at);
    assert.equal(rows[0].delta, null);
    assert.equal(portfolio(rows).missing, 0);
    assert.equal(reportRows(rows, { filter: "unconfirmed" }).length, 2);
    assert.equal(reportRows(rows, { filter: "lower" }).length, 0);
    const first = reportDocument(analyticsSnapshot(db, month, "one", at));
    const second = reportDocument(analyticsSnapshot(db, month, "two", at));
    assert.match(first, /No comparison/);
    assert.match(first, /N\/A/);
    assert.match(first, /Aurora/);
    assert.match(second, /Market/);
    assert.doesNotMatch(first, /Market/);
  }
  const db = { clients, postsSyncedAt: "2026-12-01T05:00:00Z" };
  assert.equal(analyticsSnapshot(db, month, "one", at).report.delta, -1);
  clients[0].profiles = [];
  assert.equal(analyticsSnapshot(db, month, "one", at).report.delta, null);
});

test("one small projection triages 100 clients; duplicate names and post IDs never pool activity", () => {
  const clients = Array.from({ length: 100 }, (_, i) =>
    example(
      String(i),
      i === 22 ? [post("Partial")] : i === 14 ? [] : [post()],
      { name: i < 2 ? "Cafe" : i === 22 ? "Bakery" : "Client " + i },
    ),
  );
  clients.push(
    example("demo", [], { demo: true }),
    example("archive", [], { agencyOnly: true }),
  );
  const snapshot = analyticsSnapshot(
    { clients, postsSyncedAt: at.toISOString() },
    month,
    undefined,
    at,
  );
  const { rows } = snapshot;
  assert.equal(rows.length, 100);
  assert.equal(reportRows(rows, {})[0].id, "22");
  assert.equal(reportRows(rows, { sort: "published" })[0].published, 1);
  assert.equal(
    reportRows(rows, { filter: "issues", query: " BAKERY " }).length,
    1,
  );
  assert.equal(reportRows(rows, { filter: "missing" }).length, 2);
  assert.equal(reportRows(rows, { query: "cafe" }).length, 2);
  assert.equal(portfolio(rows).published, 96);
  assert.equal(portfolio(rows).blocked, 2);
  assert.doesNotMatch(
    JSON.stringify(snapshot),
    /daily|private-copy|private-logo|personal-note|reviewonly|linkonly|instagram|creativeKit/,
  );
  for (const client of ["", null, "demo", "archive", "unknown", ["1", "2"]])
    assert.throws(() => analyticsSnapshot({ clients }, month, client), {
      status: 404,
    });
  for (const invalid of [
    "2026-00",
    "2026-13",
    "2026-1",
    "2026-11-01",
    "2026-10\n",
    null,
  ])
    assert.throws(() => reportPeriod(invalid), { status: 400 });
});

test("ambiguous normalized provider names and pooled posting profiles are excluded before export", () => {
  const data = {
    workspaces: [
      { id: "north", name: "Acme" },
      { id: "south", name: "Acme LLC" },
    ],
    profiles: [
      { id: "p1", name: "Acme" },
      { id: "p2", name: "Acme LLC" },
    ],
    accounts: ["p1", "p2"].map((profileId) => ({
      id: "a" + profileId,
      platform: "instagram",
      profileId,
    })),
    posts: ["p1", "p2"].map((profileId) => ({
      id: "z" + profileId,
      status: "published",
      scheduledFor: "2026-11-13T11:00:00Z",
      platforms: [{ accountId: "a" + profileId, profileId }],
    })),
  };
  for (const workspaces of [data.workspaces, [data.workspaces[0]]]) {
    const db = {
      clients: directory({ ...data, workspaces }, []),
      postsSyncedAt: at.toISOString(),
    };
    const { rows } = analyticsSnapshot(db, month, undefined, at);
    assert.equal(portfolio(rows).published, 0);
    for (const r of rows) {
      assert.equal(r.blocked, true);
      assert.equal(r.published, null);
      assert.throws(() => analyticsSnapshot(db, month, r.id, at), {
        status: 409,
      });
    }
  }
  assert.throws(() => single(example("one", [], { reportingHold: true })), {
    status: 409,
  });
});

test("a static file contains only one client's report, no links, scripts, workspace secrets, campaign content or unsafe CSS", () => {
  const c = example("one", [post()], {
    name: 'Tea & </title><script>alert(1)</script> "Inc"',
  });
  const db = {
    clients: [c, example("other", [post()], { name: "Foreign Customer" })],
  };
  const detail = analyticsSnapshot(db, month, "one", at);
  assert.doesNotMatch(
    JSON.stringify(detail),
    /Foreign Customer|private-logo|limit|personal-note|private-copy|reviewonly|linkonly/,
  );
  const file = reportDocument(detail, true);
  assert.match(file, /Offline snapshot/);
  assert.match(file, /Tea &amp; &lt;\/title&gt;/);
  assert.match(file, /#294412/);
  assert.match(file, /Georgia/);
  assert.match(file, /default-src 'none'/);
  assert.match(file, /not actual publication times/);
  assert.match(file, /not available/);
  assert.doesNotMatch(
    file,
    /<script|<img|<iframe|https?:|src=|href=|Foreign Customer|private-logo|personal-note|private-copy|reviewonly|linkonly|sdm-data|\.js\b/i,
  );
  c.creativeKit.primary = "red;}</style><script>";
  c.creativeKit.font = "__proto__";
  assert.doesNotMatch(
    reportDocument(single(c)),
    /<script|undefined|object Object/i,
  );
  assert.equal(syncLabel("no-date"), "Not recorded");
  assert.equal(syncLabel(null), "Not recorded");
});

test("agency-only reads reject scoped headers even with a cookie and never fall back to a different client", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-reports-"));
  mkdirSync(join(dir, "private"));
  const db = {
    clients: [
      example(),
      example("two", [], {
        name: "Foreign Customer",
        profiles: ["independent"],
      }),
      example("archive", [], { agencyOnly: true }),
    ],
  };
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(db));
  const api = await testApi(dir);
  t.after(async () => {
    await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const url = "http://127.0.0.1:" + api.port + "/api/";
  const path = url + "agency/analytics/" + month;
  const detail = path + "?client=one";
  const brief = url + "agency/brief/one/7";
  const action = url + "client/one?briefDays=7";
  for (const route of [brief, action])
    assert.equal((await fetch(route)).status, 403);
  assert.equal((await fetch(path)).status, 403);
  const login = await fetch(url + "login", {
    method: "POST",
    headers: { "x-sdm": "1", "content-type": "application/json" },
    body: JSON.stringify({ password: "temporary-test" }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  for (const headers of [
    { "x-client": "linkonly" },
    { "x-client": "reviewonly" },
    { "x-client": "expired" },
    { "x-client": "" },
    { "x-connection": "test" },
  ]) {
    for (const route of [path, detail, brief, action])
      assert.equal(
        (await fetch(route, { headers: { ...headers, cookie } })).status,
        403,
      );
  }
  const read = (address) => fetch(address, { headers: { cookie } });
  const result = await read(detail);
  const suggestion = await read(brief);
  assert.equal(suggestion.status, 200);
  assert.match(suggestion.headers.get("cache-control"), /no-store/);
  const evidence = await suggestion.json();
  assert.equal(evidence.id, "one");
  assert.doesNotMatch(
    JSON.stringify(evidence),
    /Foreign Customer|private-copy|private-logo|personal-note|reviewonly|linkonly/,
  );
  const opened = await (await read(action)).json();
  assert.equal(opened.client.id, "one");
  assert.deepEqual(opened.brief, evidence);
  assert.doesNotMatch(JSON.stringify(opened), /Foreign Customer/);
  for (const suffix of ["", "7&briefDays=7", "9"])
    assert.equal(
      (await read(url + "client/one?briefDays=" + suffix)).status,
      400,
    );
  for (const id of ["missing", "archive"]) {
    assert.equal((await read(url + "agency/brief/" + id + "/14")).status, 404);
    assert.equal(
      (await read(url + "client/" + id + "?briefDays=14")).status,
      404,
    );
  }
  for (const token of ["linkonly", "reviewonly"]) {
    const scoped = await fetch(url + "client/one", {
      headers: { cookie, "x-client": token },
    });
    assert.equal(scoped.status, 200);
    assert.doesNotMatch(
      await scoped.text(),
      /brief|historyNote|Recommended next steps|Check posting destinations/,
    );
  }
  assert.equal(result.status, 200);
  assert.match(result.headers.get("cache-control"), /no-store/);
  const summary = await result.json();
  assert.equal(summary.report.id, "one");
  assert.equal(summary.rows, undefined);
  assert.doesNotMatch(
    JSON.stringify(summary),
    /Foreign Customer|private-copy|private-logo|personal-note|reviewonly|linkonly/,
  );
  assert.equal((await (await read(path)).json()).rows.length, 2);
  for (const suffix of ["archive", "", "missing", "one&client=two"])
    assert.equal((await read(path + "?client=" + suffix)).status, 404);
  assert.equal((await read(url + "agency/analytics/2026-13")).status, 400);
  assert.equal((await fetch(detail)).status, 403);
});
