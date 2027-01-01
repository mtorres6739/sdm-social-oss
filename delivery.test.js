// One approved post reaches Zernio at most once, whatever goes wrong between.
import test from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { testApi } from "./fixtures/isolated-api.mjs";
import { arrive, roster } from "./fixtures/delivery.mjs";
import {
  claim,
  deliveryRef,
  guardTwins,
  recheckAfter,
  settle,
} from "./delivery.js";
import { deliver } from "./providers.js";
import { publishIssue } from "./client/network-rules.js";

const when = "2099-03-04T09:00";
// A saved bakery, one running server at a time, and a fake Zernio that
// remembers its posts across restarts.
function isolatedBakery(t) {
  const dir = mkdtempSync(join(tmpdir(), "sdm-delivery-"));
  mkdirSync(join(dir, "private/media"), { recursive: true });
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({
      clients: [
        {
          id: "one",
          name: "Bakery",
          zone: "America/New_York",
          profiles: ["one"],
          posts: [],
          accounts: ["facebook", "instagram"].map((platform) => ({
            id: "acct-" + platform,
            platform,
            profileId: "one",
            displayName: "Bakery " + platform,
            username: "bakery-" + platform,
            status: "connected",
          })),
        },
      ],
    }),
  );
  let api,
    cookie = "";
  const handlers = [];
  t.after(async () => {
    await api?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  async function call(path, body, headers = {}, status = 200) {
    const res = await fetch("http://127.0.0.1:" + api.port + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        "x-sdm": "1",
        ...(headers["x-client"] ? {} : { cookie }),
        ...headers,
      },
      body: body && JSON.stringify(body),
    });
    if (path === "login") cookie = res.headers.get("set-cookie").split(";")[0];
    const data = await res.json();
    assert.equal(res.status, status, data.message || path);
    return data;
  }
  return {
    dir,
    call,
    listen: (fn) => handlers.push(fn),
    async start() {
      await api?.stop();
      api = await testApi(dir, { delivery: true });
      const { child } = api;
      child.on("message", (m) => handlers.forEach((fn) => fn(m, child)));
      await call("login", { password: "temporary-test" });
    },
    client: (headers) => call("client/one", null, headers),
    change: (action, input, headers, status) =>
      call("change/one", { action, input }, headers, status),
    async sync() {
      const { revision, expires } = await call("agency/sync-impact");
      await call("sync", { confirm: true, revision, expires });
    },
  };
}
function bakery(t) {
  const shop = isolatedBakery(t);
  const seen = { creates: 0, lookups: 0 };
  const listeners = new Set();
  shop.listen((m, child) => {
    if (m === "mock-create") seen.creates++;
    if (m === "mock-lookup") seen.lookups++;
    for (const fn of listeners) fn(m, child);
  });
  const posts = async () => (await shop.client()).posts;
  async function approved(caption, patch = {}) {
    const draft = (
      await shop.change("draft", {
        caption,
        when,
        accounts: ["acct-facebook"],
        media: [],
        ...patch,
      })
    ).posts[0];
    return (await shop.change("approve", draft)).posts[0];
  }
  const find = async (caption) =>
    (await posts()).filter((p) => p.caption === caption);
  const zernio = () =>
    existsSync(join(shop.dir, "mock-zernio.json"))
      ? JSON.parse(readFileSync(join(shop.dir, "mock-zernio.json"), "utf8"))
          .posts
      : [];
  // Move a saved claim into the past, as if the wait had gone by.
  async function age(caption, minutes) {
    const file = join(shop.dir, "private/state.json.gz");
    const db = JSON.parse(gunzipSync(readFileSync(file)));
    const p = db.clients
      .flatMap((c) => c.posts)
      .find((p) => p.caption === caption && p.dispatch);
    p.dispatch.at -= minutes * 60000;
    writeFileSync(file, gzipSync(JSON.stringify(db)));
    await shop.start();
  }
  return { ...shop, seen, listeners, posts, approved, find, zernio, age };
}

test("a normal schedule claims first, looks up once, sends once and refuses a repeat", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const p = await shop.approved("Fresh bread at eight.");
  const view = await shop.change("schedule", p);
  const [sent] = view.posts;
  assert.equal(sent.id, "zernio-1");
  assert.equal(sent.status, "Scheduled");
  assert.equal(sent.remote, true);
  assert.equal(sent.sending, undefined);
  assert.equal(view.notice, undefined);
  assert.deepEqual(shop.seen, { creates: 1, lookups: 1 });
  await shop.change("schedule", p, {}, 409);
  assert.equal(shop.seen.creates, 1);
  const [saved] = shop.zernio();
  assert.match(saved.externalId, /^sdm-[a-f0-9]{40}$/);
  assert.ok(!JSON.stringify(view).includes(saved.externalId));
});

test("a lost answer is resolved by looking the post up, not by sending it again", async (t) => {
  const shop = bakery(t);
  await shop.start();
  for (const caption of [
    "Lost answer on Monday.",
    "Unreadable answer today.",
  ]) {
    const view = await shop.change("schedule", await shop.approved(caption));
    assert.match(view.notice, /linked it instead of sending it again/);
    assert.doesNotMatch(view.notice, /differs/);
    const rows = await shop.find(caption);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "Scheduled");
    assert.equal(rows[0].when, when);
  }
  assert.equal(shop.seen.creates, 2);
  assert.equal(shop.zernio().length, 2);
});

test("an unclear result locks the post; absence counts only after the wait", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const caption = "Never arrives at the bakery.";
  const p = await shop.approved(caption);
  const error = await shop.change("schedule", p, {}, 502);
  assert.match(error.message, /holding it so it can’t be sent twice/);
  const [held] = await shop.find(caption);
  assert.equal(held.status, "Approved");
  assert.deepEqual(Object.keys(held.sending).sort(), ["at", "found"]);
  assert.match(publishIssue(await shop.client(), held), /Waiting for Zernio/);

  for (const action of ["draft", "review", "approve", "schedule", "delete"])
    await shop.change(action, { ...held, when: "2099-03-05T09:00" }, {}, 409);
  await shop.change(
    "move-dates",
    { rows: [{ ...held, when: "2099-03-06T09:00" }] },
    {},
    409,
  );
  // A copy has its own reference, so compare the content instead.
  const copy = await shop.approved(caption);
  const twin = await shop.change("schedule", copy, {}, 409);
  assert.match(twin.message, /Another copy/);
  await shop.change("delete", copy);
  assert.equal(shop.seen.creates, 1);

  // Nobody else learns the reference, and a client link cannot resolve it.
  const { link } = await shop.change("link", { kind: "review" });
  const scope = { "x-client": link.token };
  const scoped = await shop.client(scope);
  assert.doesNotMatch(JSON.stringify(scoped), /sdm-|attempt|dispatch/);
  await shop.change("check-delivery", { id: p.id }, scope, 403);
  await shop.change("draft", held, scope, 409);

  const early = await shop.change("check-delivery", { id: p.id }, {}, 409);
  assert.match(early.message, /check again in 5 minutes/);
  // An unreadable answer must never pass for an absent post.
  writeFileSync(join(shop.dir, "mock-lookup-fails"), "");
  await shop.age(caption, 6);
  await shop.change("check-delivery", { id: p.id }, {}, 502);
  assert.ok((await shop.find(caption))[0].sending);
  rmSync(join(shop.dir, "mock-lookup-fails"));
  // Another Zernio login finds nothing either. That proves nothing.
  writeFileSync(join(shop.dir, "mock-other-login"), "");
  const other = await shop.change("check-delivery", { id: p.id }, {}, 409);
  assert.match(other.message, /can’t see this post’s account/);
  assert.ok((await shop.find(caption))[0].sending);
  rmSync(join(shop.dir, "mock-other-login"));
  const freed = await shop.change("check-delivery", { id: p.id });
  assert.match(freed.notice, /never received this post/);
  const [free] = await shop.find(caption);
  assert.equal(free.sending, undefined);
  assert.equal(free.status, "Approved");
  await shop.change("check-delivery", { id: p.id }, {}, 409);
});

test("editing and resending after a lost answer links the first post, never a second", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const caption = "Arrives late but it does.";
  const p = await shop.approved(caption);
  await shop.change("schedule", p, {}, 502);
  await shop.age(caption, 6);
  const freed = await shop.change("check-delivery", { id: p.id });
  const [free] = freed.posts.filter((x) => x.id === p.id);
  // The operator picks another time. Only then does the first one surface.
  const moved = (
    await shop.change("approve", { ...free, when: "2099-03-09T10:00" })
  ).posts[0];
  arrive(shop.dir);
  const before = shop.seen.creates;
  const view = await shop.change("schedule", moved);
  assert.equal(shop.seen.creates, before, "no second request to create");
  assert.match(view.notice, /linked it.*differs/);
  const rows = await shop.find(caption);
  assert.equal(rows.length, 1);
  // Show the time Zernio will really publish at, not the one just chosen.
  assert.equal(rows[0].when, when);
  assert.equal(rows[0].status, "Scheduled");
  assert.equal(shop.zernio().length, 1);
});

test("an abandoned request that finishes after the resend is refused by Zernio, not published", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const first = "Arrives late, long after.";
  const p = await shop.approved(first);
  await shop.change("schedule", p, {}, 502);
  await shop.age(first, 6);
  const freed = await shop.change("check-delivery", { id: p.id });
  const free = freed.posts.find((x) => x.id === p.id);
  const edited = (
    await shop.change("approve", { ...free, caption: "Warm buns instead." })
  ).posts[0];
  const view = await shop.change("schedule", edited);
  assert.equal(view.posts[0].status, "Scheduled");
  assert.equal(arrive(shop.dir), null, "the same key admits one request");
  assert.deepEqual(
    shop.zernio().map((x) => x.content),
    ["Warm buns instead."],
  );
  assert.doesNotMatch(JSON.stringify(await shop.client()), /"sends"/);
});

test("a spent key never blocks a post for good, and a refusal frees it at once", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const caption = "Key is spent already.";
  const p = await shop.approved(caption);
  await shop.change("schedule", p, {}, 502);
  const release = async (title, minutes) => {
    await shop.age(title, minutes);
    const { posts } = await shop.change("check-delivery", { id: p.id });
    return posts.find((x) => x.id === p.id);
  };
  const title = "Bread on the same key.";
  const again = (
    await shop.change("approve", {
      ...(await release(caption, 6)),
      caption: title,
    })
  ).posts[0];
  // Zernio knows the key but no post exists yet. Hold, do not assume.
  await shop.change("schedule", again, {}, 502);
  assert.equal(shop.zernio().length, 0);
  await shop.age(title, 6);
  const wait = await shop.change("check-delivery", { id: p.id }, {}, 409);
  assert.match(wait.message, /check again in 54 minutes/);
  const done = await shop.change("schedule", await release(title, 55));
  assert.equal(done.posts[0].status, "Scheduled");
  assert.equal(shop.zernio().length, 1);

  const q = await shop.approved("Refused, then reworded.");
  await shop.change("schedule", q, {}, 502);
  const [free] = await shop.find(q.caption);
  const fixed = (
    await shop.change("approve", { ...free, caption: "Reworded and fine." })
  ).posts[0];
  assert.equal(
    (await shop.change("schedule", fixed)).posts[0].status,
    "Scheduled",
  );
});

test("a hold always has a way out: extra copies are named, and a day without answers allows deletion", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const caption = "Arrives late, and twice.";
  const p = await shop.approved(caption);
  await shop.change("schedule", p, {}, 502);
  arrive(shop.dir);
  // Someone copied it inside Zernio, reference included.
  const file = join(shop.dir, "mock-zernio.json");
  const state = JSON.parse(readFileSync(file, "utf8"));
  state.posts.push({ ...state.posts[0], id: "zernio-copy" });
  writeFileSync(file, JSON.stringify(state));
  const view = await shop.change("check-delivery", { id: p.id });
  assert.match(view.notice, /Zernio has 2 copies/);
  assert.equal((await shop.find(caption))[0].status, "Scheduled");
  const lost = await shop.approved("Never arrives, never answers.");
  await shop.change("schedule", lost, {}, 502);
  await shop.change("delete", lost, {}, 409);
  await shop.age(lost.caption, 25 * 60);
  await shop.change("draft", lost, {}, 409);
  await shop.change("delete", lost);
  assert.deepEqual(await shop.find(lost.caption), []);
});

test("a refusal or an unreachable lookup sends nothing and leaves no hold", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const p = await shop.approved("Refused as a duplicate.");
  const error = await shop.change("schedule", p, {}, 502);
  assert.match(error.message, /Already posted today/);
  assert.equal((await shop.find(p.caption))[0].sending, undefined);
  const q = await shop.approved("Blocked before sending.");
  writeFileSync(join(shop.dir, "mock-lookup-fails"), "");
  const creates = shop.seen.creates;
  await shop.change("schedule", q, {}, 502);
  assert.equal(shop.seen.creates, creates);
  assert.equal((await shop.find(q.caption))[0].sending, undefined);
  rmSync(join(shop.dir, "mock-lookup-fails"));
  assert.equal((await shop.change("schedule", q)).posts[0].status, "Scheduled");
  // A server error may hide a saved post, so that one is held.
  const broken = await shop.approved("Broken oven, back soon.");
  await shop.change("schedule", broken, {}, 502);
  assert.ok((await shop.find(broken.caption))[0].sending);
});

test("a crash after Zernio accepted the post is recovered without a second one", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const caption = "Crash in the kitchen.";
  const p = await shop.approved(caption);
  const stored = new Promise((resolve) =>
    shop.listeners.add((m, child) => {
      if (m !== "mock-stored") return;
      child.kill("SIGKILL");
      resolve();
    }),
  );
  await assert.rejects(shop.change("schedule", p));
  await stored;
  await shop.start();
  const [held] = await shop.find(caption);
  assert.ok(held.sending, "the claim was saved before the request");
  await shop.change("schedule", held, {}, 409);
  const view = await shop.change("check-delivery", { id: p.id });
  assert.match(view.notice, /already had this post/);
  assert.equal(view.posts[0].status, "Scheduled");
  assert.equal(shop.zernio().length, 1);
});

test("a sync settles a held post, and two clicks at once send one post", async (t) => {
  const shop = bakery(t);
  await shop.start();
  const caption = "Arrives late with the sync.";
  const p = await shop.approved(caption);
  await shop.change("schedule", p, {}, 502);
  await shop.sync();
  assert.ok((await shop.find(caption))[0].sending, "still unknown");
  const { id } = arrive(shop.dir);
  await shop.sync();
  const rows = await shop.find(caption);
  assert.deepEqual(
    rows.map((r) => [r.id, r.status, r.sending]),
    [[id, "Scheduled", undefined]],
  );
  const slow = await shop.approved("Slow morning, warm buns.");
  const before = shop.seen.creates;
  const results = await Promise.allSettled([
    shop.change("schedule", slow),
    shop.change("schedule", slow, {}, 409),
  ]);
  assert.ok(results.every((r) => r.status === "fulfilled"));
  assert.equal(shop.seen.creates, before + 1);
});

const shopClient = (posts) => ({
  id: "shop",
  zone: "UTC",
  profiles: ["one"],
  accounts: [
    { id: "fb", platform: "facebook", profileId: "one", status: "connected" },
    { id: "li", platform: "linkedin", profileId: "one", status: "connected" },
  ],
  posts,
});
const local = (id, patch = {}) => ({
  id,
  status: "Approved",
  revision: 3,
  caption: "Warm bread",
  when,
  accounts: ["fb"],
  media: [],
  ...patch,
});
test("the reference survives edits; outcomes apply only to the same attempt", () => {
  const p = local("a", { edition: "fam", editionPlatform: "facebook" });
  const child = local("b", { sourcePost: "a", accounts: ["li"] });
  const c = shopClient([p, child]);
  assert.equal(
    deliveryRef(c, p),
    deliveryRef(c, { ...p, caption: "New", when: "", revision: 9 }),
  );
  assert.notEqual(deliveryRef(c, p), deliveryRef({ id: "other" }, p));
  const { dispatch, posts } = claim(c, p, 1000);
  const held = { ...c, posts };
  const row = {
    id: "z1",
    externalId: dispatch.ref,
    status: "scheduled",
    content: p.caption,
    scheduledFor: "2099-03-04T09:00:00Z",
    updatedAt: "v1",
    platforms: [{ accountId: "fb", platform: "facebook", profileId: "one" }],
  };
  assert.equal(
    settle(held, "a", "other-attempt", { kind: "sent", row }).status,
    409,
  );
  for (const kind of ["sent", "found"]) {
    const result = settle(held, "a", dispatch.attempt, { kind, row });
    const next = result.posts.find((x) => x.id === "z1");
    assert.equal(next.status, "Scheduled");
    assert.equal(next.dispatch, undefined);
    assert.equal(next.edition, "fam");
    assert.equal(result.posts.find((x) => x.id === "b").sourcePost, "z1");
  }
  // A sync imported the same post while the answer was under way.
  const imported = { ...held, posts: [...posts, { id: "z1", remote: true }] };
  assert.equal(
    settle(imported, "a", dispatch.attempt, { kind: "sent", row }).posts.filter(
      (x) => x.id === "z1",
    ).length,
    1,
  );
  // The same ID without the reference belongs to some other post.
  const clash = settle(imported, "a", dispatch.attempt, {
    kind: "sent",
    row: { ...row, externalId: null },
  });
  assert.equal(clash.status, 409);
  assert.equal(clash.posts.find((x) => x.id === "a").dispatch, undefined);
  // Zernio holds it under a profile this client no longer has.
  const moved = settle(held, "a", dispatch.attempt, {
    kind: "found",
    row: { ...row, platforms: [{ ...row.platforms[0], profileId: "two" }] },
  });
  assert.equal(moved.status, 409);
  assert.equal(moved.posts.find((x) => x.id === "a").dispatch.found, true);
  assert.equal(recheckAfter >= 180000, true, "longer than one server call");
});
test("a slow upload never creates a post after the hold could be lifted", async (t) => {
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  const methods = [];
  globalThis.fetch = async (url, init) => {
    methods.push(init.method);
    return Response.json({ data: init.method === "POST" ? { id: "z" } : [] });
  };
  const job = {
    auth: { token: "synthetic" },
    media: [],
    uploads: "x",
    body: { content: "Bread", platforms: [], scheduledFor: when + ":00Z" },
  };
  const send = (at) => deliver(job, { ref: "sdm-x", key: "k", at }, []);
  const late = await send(Date.now() - 130000);
  assert.equal(late.kind, "unsent");
  assert.deepEqual(methods, ["GET"]);
  assert.equal((await send(Date.now())).kind, "sent");
});
test("an account that moved during a hold ends the approval", () => {
  const p = local("a");
  const c = shopClient([p]);
  const { dispatch, posts } = claim(c, p);
  const outcome = { kind: "absent", message: "Not there." };
  const same = settle({ ...c, posts }, "a", dispatch.attempt, outcome);
  assert.equal(same.posts[0].status, "Approved");
  const accounts = c.accounts.map((a) => ({ ...a, profileId: "two" }));
  const moved = settle(
    { ...c, accounts, posts },
    "a",
    dispatch.attempt,
    outcome,
  );
  assert.equal(moved.posts[0].status, "Draft");
  assert.deepEqual(moved.posts[0].accounts, []);
  assert.match(moved.notice, /choose one and approve it again/);
});
test("identical posts for one account are stopped; real variations are not", () => {
  const p = local("a");
  const twin = (patch) => () =>
    guardTwins(shopClient([p, local("b", patch)]), p);
  assert.throws(twin({ dispatch: {} }), /Another copy/);
  assert.throws(
    twin({ status: "Scheduled", caption: " WARM  bread" }),
    /already/,
  );
  for (const patch of [
    {},
    { status: "Scheduled", when: "2099-03-05T09:00" },
    { status: "Scheduled", accounts: ["li"] },
    { status: "Scheduled", caption: "Cold bread" },
    { status: "Published" },
  ])
    assert.doesNotThrow(twin(patch));
});

test("hosted: the claim commits before Zernio is asked, and sign-in limits are per visitor", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-delivery-"));
  mkdirSync(join(dir, "private"));
  writeFileSync(
    join(dir, "private/import.json"),
    JSON.stringify({
      workspaces: [],
      profiles: roster("/v2/profiles"),
      accounts: roster("/v2/accounts"),
      posts: [],
    }),
  );
  const api = await testApi(dir, {
    hosted: true,
    mockStore: true,
    delivery: true,
    traceProviders: true,
  });
  t.after(async () => {
    await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const events = [];
  api.child.on("message", (m) => events.push(m));
  const call = (path, body, headers = {}) =>
    fetch("http://127.0.0.1:" + api.port + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: { "x-sdm": "1", "content-type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  const signIn = (password, ip) =>
    call("login", { password }, { "x-forwarded-for": ip });
  for (let i = 0; i < 8; i++)
    assert.equal((await signIn("wrong-password", "203.0.113.7")).status, 401);
  assert.equal((await signIn("wrong-password", "203.0.113.7")).status, 429);
  const login = await signIn("temporary-test", "198.51.100.4");
  assert.equal(login.status, 200, "another visitor is not locked out");
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const change = async (action, input) => {
    const res = await call("change/one", { action, input }, { cookie });
    return [res.status, await res.json()];
  };
  const [, { posts }] = await change("draft", {
    caption: "Lost answer online.",
    when,
    accounts: ["acct-facebook"],
    media: [],
  });
  const [, ok] = await change("approve", posts[0]);
  events.length = 0;
  const [status, view] = await change("schedule", ok.posts[0]);
  assert.equal(status, 200);
  assert.match(view.notice, /linked it/);
  const order = events.filter((m) => /^(workspace|mock-create)/.test(m));
  assert.deepEqual(order, [
    "workspace-upsert",
    "mock-create",
    "workspace-upsert",
  ]);
  const saved = await (await call("client/one", null, { cookie })).json();
  assert.equal(
    saved.posts.find((p) => p.caption === "Lost answer online.").status,
    "Scheduled",
  );
});
