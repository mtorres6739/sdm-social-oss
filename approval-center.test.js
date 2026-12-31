import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { photoInfo } from "./post-media.js";
import sharp from "sharp";
import {
  approvalOverview,
  approvalDetail,
  approvalPreview,
  approvalReceipt,
  submitApproval,
} from "./approval-center.js";
import {
  approvalRows,
  approvalAction,
  approvalSelection,
  reviewMatches,
  recordReview,
} from "./client/approval-queue.js";
import { needsFollowUp, reviewAges } from "./client/approvals.js";
import {
  refreshMatches,
  stageMatches,
  matchReview,
} from "./profile-matches.js";
import { healthRef } from "./account-health.js";
import { testApi } from "./fixtures/isolated-api.mjs";

test("late receipt evidence refreshes only the matching visible operation after timeout or a tab generation change", () => {
  const response = {
    saved: true,
    operation: "alpha",
    revision: "exact",
    ref: "client",
    count: 12,
  };
  for (const [waiting, current, hidden, recheck] of [
    [true, true, false, false],
    [true, false, false, true],
    [false, true, false, true],
    [false, false, true, false],
  ]) {
    const op = { ...response },
      state = { waiting, current, hidden };
    assert.equal(recordReview(op, { ...op }, response, state), false);
    assert.equal(
      recordReview(op, op, { ...response, revision: "other" }, state),
      false,
    );
    assert.ok(!op.confirmed);
    assert.equal(recordReview(op, op, response, state), recheck);
    assert.ok(op.confirmed);
    assert.equal(recordReview(op, op, response, state), false);
  }
});

const now = new Date("2027-01-01T12:00Z");
const auth = { session: "session", key: "test" };
const photo = "/media/cd6d9202-2092-49d8-9ed1-4df2d5f13f98.jpg";
const later = "/media/cd6d9202-2092-49d8-9ed1-4df2d5f13f99.jpg";
function draft(n, values = {}) {
  return {
    id: "saved-" + n,
    caption: "A private proposal " + n,
    revision: 1,
    accounts: [],
    media: [],
    when: "",
    status: "Draft",
    ...values,
  };
}
function client(i) {
  const id = "client-" + i;
  return {
    id,
    workspace: id,
    name: "Office " + i,
    profiles: ["profile-" + i],
    zone: "America/Phoenix",
    accounts: ["facebook", "linkedin"].map((platform, j) => ({
      id: "account-" + i + "-" + j,
      profileId: "profile-" + i,
      displayName: "Example page " + j,
      platform,
      status: "connected",
    })),
    posts: [
      draft(1, { accounts: ["account-" + i + "-0"] }),
      draft(2, { monthlyPlan: true }),
    ],
    library: [],
  };
}
const setup = () => {
  const clients = [client(1), client(2)];
  clients[0].posts[0].media = [photo, later];
  clients[0].library = [photo, later];
  clients[0].assetInfo = Object.fromEntries(
    [photo, later].map((src, i) => [
      src,
      {
        type: "image",
        digest: "photo" + i,
        width: 800,
        height: 800,
        bytes: 1024,
      },
    ]),
  );
  clients[0].reviewerLink = { token: "reviewonly", expires: +now + 6e4 };
  clients[0].link = { token: "fulleditor", expires: +now + 864e5 };
  return { clients };
};
const overview = (db) => approvalOverview(db, auth, now).rows;
function selection(db, c = db.clients[0]) {
  const row = overview(db).find((x) => x.ref === healthRef(c.id));
  const { ref, context } = row;
  const detail = approvalDetail(db, ref, context, auth, now);
  return {
    ref,
    context,
    posts: detail.items.map((p) => p.key),
    fill: [detail.choices.at(-1).key],
  };
}
function confirm({ summary, ...input }) {
  return { ...input, confirm: true };
}
const save = (db, body, date = now) =>
  submitApproval(
    db,
    auth,
    body,
    (_, post) => ({ ...post, revision: post.revision + 1 }),
    date,
  );

test("100 clients: saved readiness separates overlapping counts, hidden and remote posts, unknown ages and practice IDs", () => {
  const db = { clients: Array.from({ length: 100 }, (_, i) => client(i)) };
  const [a, b, c] = db.clients;
  db.clients.push(
    {
      ...client(111),
      demo: true,
      accounts: [{ id: "facebook" }, { id: "instagram" }],
    },
    { ...client(112), agencyOnly: true },
  );
  a.posts.push(
    draft(3, { remote: true, accounts: [a.accounts[1].id] }),
    draft(4, { agencyOnly: true }),
    draft(5, { status: "Changes requested" }),
    draft(6, { status: "Approved" }),
  );
  for (const [i, at] of [
    "2026-12-30T12:00:00Z",
    "2026-12-30T12:00:00.001Z",
    "2026-02-30T13:00Z",
    "2026-01-01",
    null,
    "2030-01-01T00:00:00Z",
  ].entries())
    a.posts.push(draft(10 + i, { status: "In review", reviewRequestedAt: at }));
  b.posts.push(
    draft(3, { status: "In review", reviewRequestedAt: "2026-12-28T12:00Z" }),
  );
  c.matchState = "pending";
  const before = structuredClone(db);
  const rows = overview(db);
  assert.deepEqual(db, before);
  assert.equal(rows.length, 100);
  assert.doesNotMatch(
    JSON.stringify(rows),
    /private proposal|account-|profile-|saved-|Example page|client-/,
  );
  assert.equal(rows[0].name, b.name);
  const r = rows[1];
  assert.equal(r.name, a.name);
  assert.deepEqual(
    [r.drafts, r.ready, r.assign, r.blocked, r.imported, r.textOnly, r.missing],
    [2, 1, 1, 0, 1, 2, 1],
  );
  assert.deepEqual(
    [r.waiting, r.overdue, r.unknown, r.changes, r.approved],
    [6, 1, 4, 1, 1],
  );
  assert.equal(reviewAges(a.posts, +now).due, 1);
  assert.equal(a.posts.filter((p) => needsFollowUp(p, +now)).length, 1);
  assert.equal(approvalRows(rows, "office 0", "overdue").length, 1);
  assert.equal(approvalRows(rows, "", "ready").length, 99);
  assert.equal(approvalAction(r, "all")[1], "Waiting 48h+");
  for (const [k, status] of Object.entries({
    changes: "Changes requested",
    waiting: "In review",
    approved: "Approved",
  }))
    assert.equal(approvalAction(r, k)[1], status);
  const paused = approvalRows(rows, "", "paused");
  assert.equal(paused.length, 1);
  assert.equal(paused[0].context, undefined);
  assert.equal(paused[0].drafts, undefined);
});

test("blocked text, malformed media or channels, inaccessible URLs and repeated identities never qualify", () => {
  const db = setup(),
    [c, b] = db.clients;
  c.avoidPhrases = "limited offer";
  const masks = [
    { caption: "[edit]" },
    { caption: "［terms］" },
    { caption: "ＬＩＭＩＴＥＤ offer" },
    { caption: "\u200b " },
    { when: "not-a-time" },
    { accounts: ["bad"] },
    { accounts: null },
    { media: ["https://outside.invalid/unverified.jpg"] },
    { media: "bad" },
    { revision: null },
  ];
  c.posts = masks.map((patch, i) => draft(i, patch));
  const info = overview(db).find((x) => x.name === c.name);
  assert.equal(info.blocked, masks.length);
  assert.equal(info.missing, masks.length - 2);
  assert.equal(info.textOnly, masks.length - 2);
  const pick = selection(db);
  assert.throws(() => approvalPreview(db, auth, pick, now), { status: 409 });
  const detail = approvalDetail(db, info.ref, info.context, auth, now);
  assert.doesNotMatch(
    JSON.stringify(detail),
    /outside.invalid|reviewonly|fulleditor/,
  );
  c.posts = [draft(1, { media: [photo] })];
  b.library = [photo];
  assert.equal(overview(db).find((x) => x.name === c.name).mediaCheck, 1);
  assert.throws(() => approvalPreview(db, auth, selection(db), now), {
    status: 409,
  });
  b.library = [];
  c.posts.push({ ...c.posts[0] });
  assert.equal(overview(db).find((x) => x.name === c.name).paused, true);
  c.posts[1] = draft(2, { status: "In review", media: "bad" });
  assert.equal(overview(db).find((x) => x.name === c.name).paused, true);
  c.posts[1] = draft(2, { status: "In review", accounts: "bad" });
  assert.equal(overview(db).find((x) => x.name === c.name).paused, true);
});
test("ambiguous reviewer-facing identities and duplicate grants pause or disqualify destinations", () => {
  const db = setup(),
    [a, b] = db.clients;
  a.accounts[1] = {
    ...a.accounts[0],
    id: "alternate",
    username: "different handle",
  };
  assert.equal(overview(db).find((x) => x.name === a.name).blocked, 2);
  a.accounts[1].displayName = "  " + a.accounts[1].id + "  ";
  assert.equal(overview(db).find((x) => x.name === a.name).ready, 1);
  const row = overview(db).find((x) => x.name === a.name);
  assert.equal(
    approvalDetail(db, row.ref, row.context, auth, now).choices.length,
    1,
  );
  b.link = { ...a.reviewerLink };
  assert.ok(overview(db).every((r) => r.paused));
});

test("preview requires exact, unique selections and chooses accounts only for unassigned local drafts", () => {
  const db = setup(),
    [c, b] = db.clients;
  const params = selection(db),
    other = selection(db, b);
  const { ref, context, posts, fill } = params;
  const { items } = approvalDetail(db, ref, context, auth, now);
  assert.equal(approvalSelection(items, { posts, fill }).valid, true);
  assert.equal(approvalSelection(items, { posts, fill: [] }).valid, false);
  for (const patch of [
    { posts: [] },
    { posts: [posts[0], posts[0]] },
    { posts: [posts[0]] },
    { fill: [] },
    { fill: [...fill, ...fill] },
    {
      posts: Array.from({ length: 13 }, (_, i) => String(i).padStart(64, "0")),
    },
  ])
    assert.throws(
      () => approvalPreview(db, auth, { ...params, ...patch }, now),
      { status: 400 },
    );
  for (const patch of [
    { posts: other.posts },
    { fill: other.fill },
    { ref: other.ref },
  ])
    assert.throws(
      () => approvalPreview(db, auth, { ...params, ...patch }, now),
      { status: 409 },
    );
  const plan = approvalPreview(db, auth, params, now);
  assert.doesNotMatch(
    JSON.stringify(plan),
    /profile-|client-|account-|saved-|fulleditor|reviewonly/,
  );
  assert.equal(plan.summary.access.reviewer, c.reviewerLink.expires);
  assert.deepEqual(
    plan.summary.items.map((p) => p.channels[0]),
    ["facebook · Example page 0", "linkedin · Example page 1"],
  );
  const input = confirm(plan),
    before = structuredClone(db);
  for (const patch of [
    { confirm: false },
    { caption: "replacement" },
    { status: "Approved" },
    { review: true },
  ])
    assert.throws(() => save(db, { ...input, ...patch }), { status: 400 });
  for (const patch of [
    { posts: [...posts].reverse() },
    { operation: "a".repeat(36) },
    { ref: other.ref },
    { revision: "0".repeat(64) },
  ])
    assert.throws(() => save(db, { ...input, ...patch }), { status: 409 });
  assert.throws(
    () => submitApproval(db, { ...auth, session: "new" }, input, () => {}, now),
    { status: 409 },
  );
  assert.throws(() => save(db, input, new Date(plan.expires)), { status: 409 });
  assert.deepEqual(db, before);
  const { result, next } = save(db, input);
  assert.deepEqual(db, before);
  const moved = next.clients[0].posts;
  assert.deepEqual(
    moved.map((p) => p.accounts),
    [[c.accounts[0].id], [c.accounts[1].id]],
  );
  assert.ok(
    moved.every(
      (p) =>
        p.status === "In review" &&
        p.reviewRequestedAt === now.toISOString() &&
        p.revision === 2,
    ),
  );
  assert.deepEqual(moved[0].media, [photo, later]);
  assert.equal(next.clients[1], b);
  const receipt = approvalReceipt(next, auth, plan.operation),
    record = { ...input, count: 2 };
  assert.deepEqual(receipt, result);
  assert.ok(reviewMatches(record, receipt));
  for (const key of ["ref", "revision", "count", "operation"])
    assert.equal(reviewMatches(record, { ...receipt, [key]: "wrong" }), false);
  assert.equal(
    approvalReceipt(next, { ...auth, session: "new" }, plan.operation).saved,
    false,
  );
  assert.throws(() => save(next, input), { status: 409 });
});

test("same-count content swaps, grant expiration and permission, roster or attachment drift reject every post", () => {
  const db = setup();
  db.clients[0].posts.push(
    draft(5, { status: "In review", reviewRequestedAt: "2027-01-01T10:00Z" }),
  );
  const plan = approvalPreview(db, auth, selection(db), now);
  const input = confirm(plan);
  assert.equal(plan.summary.queue.length, 1);
  const variants = [
    (a) => (a.posts[1].caption += "!"),
    (a) => (a.posts[1].id = "replacement"),
    (a) => (a.posts[1].version = "changed"),
    (a) => a.posts[1].revision++,
    (a) => (a.posts[1].when = "2027-01-01T13:45"),
    (a) => a.posts[0].media.reverse(),
    (a) => (a.posts[2].caption = "changed queue"),
    (a) => (a.posts[2].status = "Approved"),
    (a) => (a.posts[1].status = "Changes requested"),
    (a) => (a.reviewerLink.token = "renewed"),
    (a) => (a.link = null),
    (a) => (a.accounts[0].displayName = "renamed"),
    (a) => (a.accounts[1].status = "Reconnect"),
    (a) => (a.avoidPhrases = "unrelated wording"),
    (a) => (a.matchState = "review"),
    (a, b) => b.library.push(photo),
    (a, b) => b.accounts.push(a.accounts[0]),
  ];
  for (const mutate of variants) {
    const copy = structuredClone(db);
    mutate(...copy.clients);
    const snapshot = structuredClone(copy);
    assert.throws(() => save(copy, input), { status: 409 });
    assert.deepEqual(copy, snapshot);
  }
  assert.throws(() => save(db, input, new Date(+now + 60000)), { status: 409 });
});

test("a sibling roster replacement invalidates a confirmed group's old submission even without a change to the chosen client", () => {
  const clients = [client(1), client(2)];
  clients[0].name = clients[1].name = "Office";
  let db = refreshMatches({ clients, postsSyncedAt: "2026-12-01T00:00:00Z" });
  db = stageMatches(db, clients[0].id, {
    confirm: true,
    revision: matchReview(db, clients[0].id).revision,
    pairs: clients.map((c) => ({ profile: c.profiles[0], workspace: c.id })),
  });
  db = refreshMatches(db, true);
  const input = confirm(approvalPreview(db, auth, selection(db), now));
  db.clients[1].accounts[0].id = "other";
  assert.throws(() => save(db, input), { status: 409 });
  assert.ok(overview(db).every((r) => r.paused));
});

test("a malformed remote review pauses only its workspace in a hundred-client portfolio", () => {
  const db = { clients: Array.from({ length: 100 }, (_, n) => client(n)) };
  db.clients[0].posts.push(
    draft(3, { remote: true, status: "In review", accounts: "not an array" }),
  );
  const rows = overview(db);
  assert.equal(rows.length, 100);
  assert.equal(rows.filter((x) => x.ready).length, 99);
  assert.equal(rows.at(-1).paused, true);
  assert.equal(rows.at(-1).context, undefined);
});

test("isolated review API: writable agency only, atomic failed persistence, concurrent submissions, receipt and immediate scoped review visibility, no providers", async (t) => {
  const root = "/api/agency/approval-center",
    dir = mkdtempSync(join(tmpdir(), "sdm-approval-"));
  let api,
    cookie = "",
    calls = 0;
  t.after(async () => {
    if (api) await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = setup(),
    [a, b] = db.clients;
  for (const link of [a.link, a.reviewerLink])
    link.expires = Date.now() + 3600000;
  a.posts.push(
    draft(3, {
      status: "In review",
      accounts: [a.accounts[0].id],
      reviewRequestedAt: new Date().toISOString(),
    }),
  );
  a.posts.push(
    draft(4, { status: "Changes requested", note: "Update before review." }),
  );
  mkdirSync(join(dir, "private/media"), { recursive: true });
  const images = await Promise.all(
    ["red", "green"].map((background) =>
      sharp({ create: { width: 800, height: 800, channels: 3, background } })
        .jpeg()
        .toBuffer(),
    ),
  );
  a.assetInfo = {
    [photo]: await photoInfo(images[0]),
    [later]: await photoInfo(images[1]),
  };
  writeFileSync(join(dir, "private/state.json"), JSON.stringify(db));
  writeFileSync(join(dir, "private", photo), images[0]);
  async function start(localPreview) {
    api = await testApi(dir, { traceProviders: true, localPreview });
    api.child.on("message", (m) => {
      if (m === "mock-fetch") calls++;
    });
  }
  function call(path, body, headers = {}) {
    return fetch("http://127.0.0.1:" + api.port + path, {
      headers: {
        cookie,
        "x-sdm": "1",
        "content-type": "application/json",
        ...headers,
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  await start(true);
  assert.equal((await call(root)).status, 403);
  assert.equal((await call(root, { confirm: true })).status, 403);
  await api.stop();
  api = null;
  await start(false);
  cookie = (await call("/api/login", { password: "temporary-test" })).headers
    .get("set-cookie")
    .split(";")[0];
  const response = await call(root);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const { rows } = await response.json();
  const { ref, context } = rows.find((x) => x.name === a.name);
  const detailPath = root + "/" + ref + "?context=" + context;
  const { items, choices } = await (await call(detailPath)).json();
  const previewPath =
    root +
    "/" +
    ref +
    "/preview?context=" +
    context +
    "&posts=" +
    items.map((i) => i.key).join(",") +
    "&fill=" +
    choices[1].key;
  const proposal = await (await call(previewPath)).json();
  assert.equal(proposal.summary.items.length, 2);
  const proof = confirm(proposal),
    receipt = root + "/receipt/" + proof.operation;
  const clientPath = "/api/client/" + a.id,
    action = clientPath + "?approval=" + context;
  assert.equal((await call(action)).status, 200);
  assert.equal(
    (await call("/api/client/" + b.id + "?approval=" + context)).status,
    409,
  );
  const viewer = { "x-client": a.reviewerLink.token };
  for (const scope of [
    viewer,
    { "x-client": a.link.token },
    { "x-connection": "no" },
    { cookie: "" },
  ]) {
    for (const url of [root, detailPath, previewPath, action, receipt])
      assert.equal((await call(url, null, scope)).status, 403, url);
    assert.equal((await call(root, proof, scope)).status, 403);
  }
  assert.equal((await call(photo, null, viewer)).status, 404);
  const reviews = async () =>
    await (await call(clientPath, null, viewer)).json();
  assert.equal((await reviews()).posts.length, 1);
  assert.equal((await call(root, proof)).status, 409);
  assert.equal((await reviews()).posts.length, 1);
  writeFileSync(join(dir, "private", later), images[1]);
  const tmp = join(dir, "private/state.tmp");
  mkdirSync(tmp);
  assert.equal((await call(root, proof)).status, 500);
  assert.equal((await reviews()).posts.length, 1);
  assert.equal((await (await call(receipt)).json()).saved, false);
  rmSync(tmp, { recursive: true });
  const replies = await Promise.all([call(root, proof), call(root, proof)]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const status = await (await call(receipt)).json();
  assert.deepEqual(status, await replies.find((x) => x.ok).json());
  assert.equal(status.count, 2);
  assert.equal(status.revision, proof.revision);
  assert.equal((await call(action)).status, 409);
  assert.equal((await call(photo, null, viewer)).status, 200);
  const page = await reviews();
  assert.equal(page.posts.length, 3);
  assert.doesNotMatch(
    JSON.stringify(page),
    /reviewReceipts|reviewonly|fulleditor|Update before review|private proposal 4/,
  );
  assert.deepEqual(
    page.posts.slice(0, 2).map((p) => p.revision),
    [2, 2],
  );
  const workspace = await (await call(clientPath)).json();
  assert.deepEqual(
    workspace.posts.slice(0, 2).map((p) => p.accounts),
    [[a.accounts[0].id], [a.accounts[1].id]],
  );
  assert.equal(workspace.posts[3].status, "Changes requested");
  assert.equal(
    workspace.posts[1].reviewRequestedAt,
    workspace.posts[0].reviewRequestedAt,
  );
  assert.equal(
    (await (await call("/api/client/" + b.id)).json()).posts[0].status,
    "Draft",
  );
  assert.equal(calls, 0);
});
