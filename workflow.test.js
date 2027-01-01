import test from "node:test";
import sharp from "sharp";
import { parsePostSheet } from "./client/importer.js";
import { startEditions, identity } from "./client/editions.js";
import assert from "node:assert/strict";
import { testApi } from "./fixtures/isolated-api.mjs";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import {
  directory,
  fromRemote,
  applyGoogleProfiles,
  prepareDelivery,
} from "./providers.js";
const seed = {
  workspaces: [
    { id: "a", name: "Acme", timezone: "America/Phoenix" },
    { id: "b", name: "Test" },
  ],
  profiles: [
    { name: "Acme", id: "one" },
    { name: "Test", id: "two" },
  ],
  accounts: [
    {
      id: "instagram",
      profileId: "one",
      platform: "instagram",
      status: "connected",
    },
  ],
  posts: [
    {
      id: "draft",
      status: "draft",
      content: "For review",
      platforms: [{ profileId: "one", accountId: "instagram" }],
    },
    {
      id: "multi",
      status: "published",
      content: "Cross-profile",
      platforms: [{ profileId: "one" }, { profileId: "two" }],
    },
  ],
};
test("clients only receive posts belonging entirely to their profiles", () => {
  const clients = directory(seed, []);
  assert.deepEqual(
    clients.find((c) => c.id === "a").posts.map((p) => p.id),
    ["draft"],
  );
  assert.deepEqual(clients.find((c) => c.id === "b").posts, []);
  const p = {
    ...seed.posts[0],
    status: "scheduled",
    scheduledFor: "2027-02-01T05:00:00Z",
  };
  assert.equal(fromRemote(clients[1], [p, p])[0].when, "2027-01-31T22:00");
  assert.equal(fromRemote(clients[1], [p, p]).length, 1);
});
test("a client link cannot save a malformed time, and an old one cannot break the calendar", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "sdm-when-"));
  mkdirSync(path.join(dir, "private"));
  const base = { caption: "Hello", media: [], accounts: [], status: "Draft" };
  writeFileSync(
    path.join(dir, "private/state.json"),
    JSON.stringify({
      clients: [
        {
          id: "one",
          name: "Acme",
          zone: "UTC",
          profiles: [],
          accounts: [],
          posts: [{ ...base, id: "old", when: null, revision: 1 }],
          link: { token: "edit", expires: Date.now() + 600000 },
        },
      ],
    }),
  );
  const api = await testApi(dir);
  t.after(async () => {
    await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const headers = {
    "x-client": "edit",
    "x-sdm": "1",
    "content-type": "application/json",
  };
  const root = "http://127.0.0.1:" + api.port + "/api/";
  const draft = (when) =>
    fetch(root + "change/one", {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "draft", input: { ...base, when } }),
    });
  for (const when of [null, 0, false, [], ["2099-01-01T09:00"], {}])
    assert.equal((await draft(when)).status, 400, JSON.stringify(when));
  for (const when of ["", undefined, "2099-01-01T09:00"])
    assert.equal((await draft(when)).status, 200);
  const view = await (await fetch(root + "client/one", { headers })).json();
  assert.equal(view.posts.length, 4);
  assert.ok(view.posts.every((p) => typeof p.when === "string"));
});
test("agency cannot schedule at a missing or ambiguous local time", async () => {
  for (const when of ["2030-03-10T02:30", "2030-11-03T01:30"])
    await assert.rejects(
      prepareDelivery(
        { zone: "America/New_York", accounts: [] },
        { when, accounts: [], media: [] },
      ),
      /clocks change/,
    );
});
test("ZUOPS Google listings use the workspace's public location fields", () => {
  const location = {
    workspace_id: "a",
    connected: true,
    location_title: "Acme Downtown",
    location_address: null,
    rating: 5,
    review_count: 1,
    google_email: "private@example.test",
  };
  const clients = directory({ ...seed, googleProfiles: [location] }, []);
  const c = clients.find((client) => client.id === "a");
  assert.equal(c.google, "Acme Downtown");
  assert.equal(c.googleLocations[0].reviews, 1);
  assert.equal(c.googleSynced, true);
  assert.equal(JSON.stringify(c).includes(location.google_email), false);
  assert.equal(clients.find((client) => client.id === "b").google, "");
  applyGoogleProfiles(c, {
    profiles: [
      { ...location, workspace_id: "b" },
      { ...location, connected: false },
      { ...location, location_address: "Main St" },
    ],
  });
  assert.equal(c.googleLocations.length, 1);
  assert.equal(c.google, "Acme Downtown · Main St");
  applyGoogleProfiles(c, null);
  assert.equal(c.googleSynced, false);
  assert.equal(c.google, "Acme Downtown · Main St");
});
test("isolated API exits on loss of its watch worker", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "sdm-worker-"));
  let server;
  t.after(async () => {
    await server?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  server = await testApi(dir);
  const exited = once(server.child, "exit", {
    signal: AbortSignal.timeout(5000),
  });
  server.child.disconnect();
  assert.deepEqual(await exited, [0, null]);
});

test("agency and client workflow, no external requests", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "sdm-test-"));
  mkdirSync(path.join(dir, "private"));
  const archive = {
    id: "inactive-post",
    status: "published",
    content: "Historical post",
    platforms: [
      { profileId: "two", accountId: "old-account", platform: "facebook" },
    ],
  };
  writeFileSync(
    path.join(dir, "private/import.json"),
    JSON.stringify({
      ...seed,
      accounts: [
        ...seed.accounts,
        {
          id: "facebook",
          platform: "facebook",
          profileId: "one",
          status: "connected",
        },
      ],
      posts: [...seed.posts, archive],
    }),
  );
  let server;
  t.after(async () => {
    await server?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  server = await testApi(dir);
  const { port } = server;
  let admin, token;
  async function call(route, body, headers = {}, status = 200) {
    const res = await fetch("http://127.0.0.1:" + port + "/api/" + route, {
      method: body ? "POST" : "GET",
      headers: { "x-sdm": "1", "content-type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await res.json();
    assert.equal(
      res.status,
      status,
      route + ": " + JSON.stringify(result).slice(0, 100),
    );
    if (route === "login")
      admin = { cookie: res.headers.get("set-cookie").split(";")[0] };
    return result;
  }
  await call("client/a", null, {}, 403);
  await call("login", { password: "temporary-test" });
  assert.equal((await call("client/shared", null, admin)).posts.length, 1);
  const change = (action, input, h = admin, status) =>
    call("change/a", { action, input }, h, status);
  const link = (await change("link")).link;
  token = { "x-client": link.token };
  assert.deepEqual(
    (await call("clients", null, token)).clients.map((c) => c.id),
    ["a"],
  );
  await call("client/b", null, token, 403);
  await call("agency/clients", null, token, 403);
  await call("agency/clients", null, { ...admin, ...token }, 403);
  await call("agency/clients", null, {}, 403);
  const directory = await call("agency/clients", null, admin);
  assert.deepEqual(
    directory.map((c) => c.id),
    ["a", "b"],
  );
  assert.deepEqual(directory[1].counts, {});
  assert.deepEqual(directory[0].channels, ["instagram", "facebook"]);
  assert.ok(!JSON.stringify(directory).includes(link.token));
  assert.equal(directory[0].schedule.daily.length, 30);
  assert.doesNotMatch(JSON.stringify(directory), /For review|Cross-profile/);
  const other = await call("change/b", { action: "link" }, admin);
  assert.equal(other.posts[0].agencyOnly, true);
  const oldView = { "x-client": other.link.token };
  assert.equal((await call("client/b", null, oldView)).posts.length, 0);
  await call(
    "change/b",
    { action: "approve", input: other.posts[0] },
    oldView,
    403,
  );
  await change("link", {}, token, 400);
  await change("brand", { connectUrl: "https://example.org/join" });
  const connect = (await change("link", { kind: "connect" })).connectLink;
  const access = { "x-connection": connect.token };
  await call("agency/clients", null, access, 403);
  await call("agency/clients", null, { ...admin, ...access }, 403);
  const summary = await call("connections", null, { ...admin, ...access });
  assert.deepEqual(Object.keys(summary).sort(), [
    "accounts",
    "agency",
    "connectUrl",
    "invites",
    "name",
  ]);
  assert.equal(summary.connectUrl, "https://example.org/join");
  assert.equal(summary.accounts[0].platform, "instagram");
  await call("client/a", null, { "x-client": connect.token }, 403);
  await call("connections", null, { "x-connection": link.token }, 403);
  const view = await call("client/a", null, token);
  assert.ok(
    !(
      "connectLink" in view ||
      "connectUrl" in view ||
      "link" in view ||
      "invites" in view
    ),
  );
  await change("revoke", { kind: "connect" });
  await call("connections", null, access, 403);
  await call("client/a", null, token);
  const image = async (color) => {
    const pixels = await sharp({
      create: { width: 600, height: 600, channels: 3, background: color },
    })
      .jpeg()
      .toBuffer();
    const form = new FormData();
    form.set("image", new Blob([pixels], { type: "image/jpeg" }), "mock.jpg");
    const res = await fetch("http://127.0.0.1:" + port + "/api/media/a", {
      method: "POST",
      headers: { "x-sdm": "1", ...admin },
      body: form,
    });
    assert.equal(res.status, 200);
    return (await res.json()).url;
  };
  const draft = {
    caption: "Local test",
    when: "2029-01-20T09:00",
    accounts: ["instagram"],
    media: [await image("green")],
  };
  await change("import", { rows: [draft, { caption: "" }] }, token, 400);
  let d = (await change("review", draft, token)).posts[0];
  assert.equal(d.status, "In review");
  await change("schedule", d, admin, 400);
  let update = (
    await change("revise", { ...d, note: "Replace picture" }, token)
  ).posts[0];
  assert.equal(update.note, "Replace picture");
  assert.equal(
    (await call("agency/clients", null, admin))[0].counts["Changes requested"],
    1,
  );
  await change("approve", d, admin, 409);
  let approved = (
    await change("approve", { ...update, caption: "Edited" }, token)
  ).posts[0];
  assert.equal(approved.status, "Approved");
  await change("schedule", approved, token, 400);
  await change("schedule", approved, admin, 400);
  assert.equal((await change("delete", approved, token)).posts.length, 1);
  await t.test(
    "review links are independent, scoped and decide only the exact pending version",
    async () => {
      const kind = "reviewer";
      await change("link", { kind: "unknown" }, admin, 400);
      const created = await change("link", { kind });
      assert.equal(created.link.token, link.token);
      const reviewer = { "x-client": created.reviewerLink.token };
      const both = { ...admin, ...reviewer };
      assert.deepEqual(await call("clients", null, both), {
        reviewer: true,
        clients: [{ id: "a", name: "Acme" }],
      });
      assert.equal((await call("client/a", null, both)).posts.length, 0);
      await call("client/b", null, reviewer, 403);
      await call("agency/clients", null, reviewer, 403);
      await call("agency/clients", null, both, 403);
      await call("media/a", {}, both, 403);
      await call("sync", {}, both, 403);
      await call(
        "connections",
        null,
        { "x-connection": reviewer["x-client"] },
        403,
      );
      for (const action of [
        "brand",
        "link",
        "revoke",
        "import",
        "schedule",
        "unschedule",
        "draft",
        "review",
        "delete",
        "generate",
        "month-captions",
        "move-dates",
        "invite",
      ])
        await change(action, {}, both, 403);
      const editor = await call("client/a", null, token);
      assert.ok(!("reviewerLink" in editor));
      await change(
        "approve",
        { id: editor.posts[0].id, revision: 0 },
        reviewer,
        409,
      );

      const base = "http://127.0.0.1:" + port;
      const image = await sharp({
        create: { width: 2, height: 2, channels: 3, background: "white" },
      })
        .png()
        .toBuffer();
      const body = new FormData();
      body.set("image", new Blob([image]), "sample.png");
      const upload = await fetch(base + "/api/media/a", {
        method: "POST",
        headers: { "x-sdm": "1", ...admin },
        body,
      });
      assert.equal(upload.status, 200);
      const { url } = await upload.json();
      const mediaStatus = async () => {
        const r = await fetch(base + url, { headers: both });
        await r.arrayBuffer();
        return r.status;
      };
      assert.equal(await mediaStatus(), 404);
      let post = (
        await change("import", {
          review: true,
          rows: [{ ...draft, media: [url] }],
        })
      ).posts[0];
      assert.ok(Date.parse(post.reviewRequestedAt));
      assert.equal(
        (await call("agency/clients", null, admin))[0].approvals.count,
        1,
      );
      const queue = await call("client/a", null, both);
      assert.deepEqual(Object.keys(queue).sort(), [
        "expires",
        "id",
        "name",
        "posts",
        "zone",
      ]);
      assert.equal(queue.posts.length, 1);
      assert.deepEqual(queue.posts[0].channels, [{ platform: "instagram" }]);
      assert.deepEqual(queue.posts[0].media, [url]);
      assert.equal(await mediaStatus(), 200);
      const pick = ({ id, revision, version }) => ({ id, revision, version });
      const decision = pick(queue.posts[0]);
      await change(
        "approve",
        { ...decision, caption: "Changed" },
        reviewer,
        403,
      );
      await change(
        "approve",
        { ...decision, version: "different" },
        reviewer,
        409,
      );
      await change("revise", { ...decision, note: "  " }, reviewer, 400);
      await change(
        "revise",
        { ...decision, note: "x".repeat(1501) },
        reviewer,
        400,
      );
      const done = await change(
        "revise",
        { ...decision, note: "Please clarify." },
        reviewer,
      );
      assert.deepEqual(done.posts, []);
      assert.equal(await mediaStatus(), 404);
      post = (await call("client/a", null, token)).posts.find(
        (p) => p.id === post.id,
      );
      assert.equal(post.status, "Changes requested");
      assert.equal(post.note, "Please clarify.");
      assert.ok(!post.reviewRequestedAt);
      post = (await change("review", { ...post, caption: "Clarified" }, token))
        .posts[0];
      assert.ok(Date.parse(post.reviewRequestedAt));
      await change("approve", decision, reviewer, 409);
      await change("brand", { avoidPhrases: "Clarified" });
      assert.equal(
        (await call("client/a", null, reviewer)).posts[0].needsUpdate,
        true,
      );
      await change("approve", pick(post), reviewer, 400);
      await change("brand", { avoidPhrases: "" });
      assert.equal((await change("approve", pick(post), both)).posts.length, 0);
      await change("approve", pick(post), reviewer, 409);
      const approved = (await call("client/a", null, admin)).posts.find(
        (p) => p.id === post.id,
      );
      const { reviewRequestedAt, ...saved } = post;
      assert.deepEqual(approved, {
        ...saved,
        status: "Approved",
        note: "",
        revision: post.revision + 1,
      });
      await change("delete", approved);
      const replacement = await change("link", { kind });
      await call("client/a", null, both, 403);
      await change("revoke", { kind });
      await call(
        "clients",
        null,
        { "x-client": replacement.reviewerLink.token },
        403,
      );
      await call("client/a", null, token);
    },
  );
  await t.test(
    "agency date moves are atomic, reset decisions and never schedule or edit provider content",
    async () => {
      const first = (await change("approve", draft)).posts[0];
      const second = (
        await change("review", { ...draft, caption: "Another post" })
      ).posts[0];
      const before = await call("client/a", null, admin);
      const remote = before.posts.find((p) => p.remote);
      const rows = [first, second].map(({ id, revision }, i) => ({
        id,
        revision,
        when: "2099-11-1" + i + "T09:30",
      }));
      await change("move-dates", { rows }, token, 403);
      await change(
        "move-dates",
        { rows: [rows[0], { ...rows[1], revision: 99 }] },
        admin,
        409,
      );
      await change(
        "move-dates",
        { rows: [rows[0], { ...rows[1], when: rows[0].when }] },
        admin,
        409,
      );
      await change(
        "move-dates",
        { rows: [rows[0], { ...rows[1], id: remote.id }] },
        admin,
        409,
      );
      assert.deepEqual(await call("client/a", null, admin), before);
      const moved = await change("move-dates", { rows });
      for (const post of [first, second]) {
        const next = moved.posts.find((p) => p.id === post.id);
        assert.equal(next.status, "Draft");
        assert.equal(next.revision, post.revision + 1);
        assert.equal(next.caption, post.caption);
        assert.ok(!next.reviewRequestedAt);
        await change("approve", post, admin, 409);
        await change("schedule", next, admin, 400);
        await change("delete", next);
      }
    },
  );
  const bakery = (action, input) =>
    call("change/sunny-side", { action, input }, admin);
  await call(
    "change/sunny-side",
    { action: "link", input: { kind: "reviewer" } },
    admin,
    400,
  );
  await bakery("revoke", { kind: "review" });
  let p = (await bakery("approve", { ...draft, media: ["/bakery/1.webp"] }))
    .posts[0];
  let scheduled = (await bakery("schedule", p)).posts[0];
  assert.equal(scheduled.status, "Scheduled");
  assert.equal((await bakery("unschedule", scheduled)).posts[0].when, "");
  const remote = (await call("client/a", null, token)).posts[0];
  const corrected = (
    await change(
      "approve",
      { ...remote, caption: "Proposed edit", media: draft.media },
      token,
    )
  ).posts[0];
  assert.equal(corrected.localReview, true);
  await change("delete", corrected, token, 400);
  await call("keys", { ZERNIO_API_KEY: "test-private-key" }, token, 403);
  const origin = "http://127.0.0.1:" + port;
  await call("auth/zuops/start", {}, token, 403);
  async function signIn(name, cancel = false) {
    const { url } = await call(
      "auth/" + name + "/start",
      {},
      { ...admin, origin },
    );
    const { searchParams: q, origin: iss } = new URL(url);
    assert.equal(q.get("code_challenge_method"), "S256");
    assert.ok(!url.includes("code_verifier"));
    const fields = { state: q.get("state"), iss };
    if (cancel) fields.error = "access_denied";
    else fields.code = q.get("code_challenge");
    const target = q.get("redirect_uri") + "?" + new URLSearchParams(fields);
    const follow = async () =>
      (await fetch(target, { headers: admin, redirect: "manual" })).headers.get(
        "location",
      );
    assert.equal(
      await follow(),
      "/settings?auth=" + (cancel ? "cancelled" : "connected"),
    );
    assert.equal(await follow(), "/settings?auth=failed");
  }
  await signIn("zuops", true);
  assert.equal((await call("clients", null, admin)).connected.zuops, false);
  await signIn("zuops");
  await signIn("zernio");
  assert.equal((await call("clients", null, admin)).modes.zernio, "oauth");
  await change("fill", {}, token, 403);
  await change("brand", {
    about: "Edited summary",
    services: "Lighting, Ceiling fans, Outlets",
    website: "https://example.com",
    google: "Preferred location",
    audience: "Homeowners",
    serviceArea: "Phoenix",
    preferredCta: "Book an estimate.",
    avoidPhrases: "Risk free",
    guidelines: "Verify license numbers.",
  });
  await change(
    "brand",
    { services: "Overwrite", connectUrl: "not https" },
    admin,
    400,
  );
  await change(
    "brand",
    { services: "Overwrite", audience: "x".repeat(301) },
    admin,
    400,
  );
  await change(
    "brand",
    { services: "Overwrite", avoidPhrases: "" },
    token,
    403,
  );
  const approvedGuide = await call("client/a", null, token);
  assert.equal(approvedGuide.services, "Lighting, Ceiling fans, Outlets");
  assert.equal(approvedGuide.avoidPhrases, "Risk free");
  const blocked = { ...draft, caption: "RI\u200bSK   FREE lighting" };
  await change("review", blocked, token, 400);
  await change("approve", blocked, admin, 400);
  await change("import", { rows: [draft, blocked], review: true }, admin, 400);
  const filled = await change("fill");
  assert.deepEqual(filled.added, ["voice"]);
  assert.equal(filled.partial, false);
  const filledBrand = await call("client/a", null, admin);
  assert.equal(filledBrand.about, "Edited summary");
  assert.equal(filledBrand.website, "https://example.com");
  assert.equal(filledBrand.services, "Lighting, Ceiling fans, Outlets");
  assert.equal(filledBrand.google, "Preferred location");
  assert.equal(filledBrand.googleLocations[0].title, "Acme Central");
  assert.equal(filledBrand.voice, "Helpful");
  const sites = "agency/websites";
  await call("agency/website-import", null, token, 403);
  await call("agency/website-import", { ids: ["a"] }, token, 403);
  await call("agency/website-worker", null, admin, 403);
  assert.equal(
    (await call("agency/website-import", null, admin)).jobs.length,
    0,
  );
  await call("agency/zuops-workspaces", null, token, 403);
  assert.deepEqual(await call("agency/zuops-workspaces", null, admin), [
    { id: "a", name: "Acme LLC", website: "https://example.com" },
  ]);
  await call(sites, { ids: ["a"] }, token, 403);
  await call(sites, { ids: ["a", "a"] }, admin, 400);
  await call(sites, { ids: ["a", "b", "c", "d", "e"] }, admin, 400);
  await call(sites, { ids: ["a", "missing"] }, admin, 403);
  const scan = await call(
    sites,
    {
      ids: ["a", "b"],
      website: "https://unrelated.test",
      start: true,
    },
    admin,
  );
  assert.equal(scan[0].status, "ready");
  assert.equal(scan[0].services, 2);
  assert.equal(scan[0].requested, true);
  assert.equal(scan[1].status, "missing");
  assert.equal(
    (await call(sites, { ids: ["a"], checkOnly: true }, admin))[0].requested,
    false,
  );
  assert.equal((await call("client/a", null, admin)).about, "Edited summary");
  assert.equal((await change("setup")).google, "Acme Central · Main Street");
  assert.deepEqual(
    (await change("generate", { topic: "Decor", count: 1 }, token)).ideas,
    ["A test caption"],
  );
  const monthlyRequest = { topic: "Decor", count: 1 };
  await change("month-captions", monthlyRequest, token, 403);
  await change("month-captions", { ...monthlyRequest, count: 8 }, admin, 400);
  assert.deepEqual(await change("month-captions", monthlyRequest), {
    ideas: ["A test caption"],
  });
  assert.deepEqual(
    await change("month-captions", { ...monthlyRequest, count: 3 }),
    {
      ideas: ["First", "", "Third"],
    },
  );
  await t.test(
    "over-limit suggestions remain editable without splitting emoji or shifting later rows",
    async () => {
      const { ideas } = await change("month-captions", {
        ...monthlyRequest,
        count: 4,
      });
      assert.deepEqual(ideas, [
        "a".repeat(14999) + "🌵",
        "",
        "Third",
        "Fourth",
      ]);
      await change("draft", { ...draft, caption: ideas[0] }, admin, 400);
    },
  );
  assert.deepEqual((await call("client/a", null, admin)).ideas, [
    "A test caption",
  ]);
  const invited = await change("invite", {
    profileId: "one",
    platform: "instagram",
  });
  assert.equal(invited.invites[0].url, "https://example.org/invitation");
  await change("approve", { ...draft, media: [] }, token, 400);
  const ready = (
    await change("approve", { ...draft, media: [await image("navy")] }, token)
  ).posts[0];
  await change("brand", {
    avoidPhrases: ready.caption.slice(0, 2) + "\u200b" + ready.caption.slice(2),
  });
  await change("schedule", ready, admin, 400);
  await change("brand", { avoidPhrases: "Risk free" });
  const posted = (await change("schedule", ready, admin)).posts[0];
  assert.equal(posted.status, "Scheduled");
  assert.equal(posted.remote, true);
  await t.test(
    "network versions become separate drafts, each with its own approval and exact mocked publish request",
    async () => {
      const original = (
        await change("draft", {
          ...draft,
          caption: "Shared original",
          when: "",
          accounts: ["instagram", "facebook"],
        })
      ).posts[0];
      const client = await call("client/a", null, admin);
      const rows = startEditions(client, original).map(
        ({ platform, ...row }) => ({
          ...row,
          platform,
          media: [],
          caption:
            platform === "instagram"
              ? "IG studio version"
              : "FB studio version",
        }),
      );
      rows.find((r) => r.accounts.includes("instagram")).media = [
        await image("blue"),
      ];
      const created = (
        await change("editions", { source: identity(original), rows })
      ).posts.slice(0, 2);
      assert.equal(created[0].id, original.id);
      assert.ok(
        created[0].edition && created[0].edition === created[1].edition,
      );
      assert.equal(created.length, 2);
      assert.ok(
        created.every(
          (p) =>
            p.status === "Draft" &&
            !p.when &&
            !p.remote &&
            p.accounts.length === 1,
        ),
      );
      for (const version of created) {
        await change("schedule", version, admin, 400);
        const approved = (
          await change("approve", { ...version, when: "2098-10-05T10:10" })
        ).posts[0];
        const scheduled = (
          await change("schedule", {
            ...approved,
            caption: "Ignore unsaved client override",
          })
        ).posts[0];
        assert.equal(scheduled.caption, version.caption);
        assert.equal(scheduled.id, "version-" + version.accounts[0]);
      }
      const after = await call("client/a", null, admin);
      assert.equal(
        after.posts.some((p) => p.id === original.id),
        false,
      );
      const family = after.posts.filter(
        (p) => p.edition === created[0].edition,
      );
      assert.equal(family.length, 2);
      assert.ok(
        family.every(
          (p) =>
            p.status === "Scheduled" && p.id === "version-" + p.editionPlatform,
        ),
      );
      assert.deepEqual(
        after.posts.find((p) => p.id === posted.id),
        posted,
      );
    },
  );
  const saved = readFileSync(path.join(dir, "private/access.json"), "utf8");
  assert.equal(saved.includes("test-access-token"), false);
  await call("auth/zernio/disconnect", {}, admin);
  // A workspace-only sync is not evidence of recent post coverage.
  const workspace = await call("agency/sync-impact", null, admin);
  assert.deepEqual(workspace.sources, { zuops: true, zernio: false });
  const confirm = ({ revision, expires }) => ({
    revision,
    expires,
    confirm: true,
  });
  // A workspaces-only connection cannot authorize profile verification.
  await call("agency/sync-impact?match=a&revision=example", null, admin, 409);
  await call(
    "sync",
    { ...confirm(workspace), match: { id: "a", revision: "example" } },
    admin,
    409,
  );
  await call("sync", confirm(workspace), admin);
  await call("sync", confirm(workspace), admin, 409);
  assert.equal(
    (await call("agency/analytics/2025-11", null, admin)).postsSyncedAt,
    null,
  );
  await call("keys", { ZERNIO_API_KEY: "test-wrong-key" }, admin, 502);
  assert.equal((await call("clients", null, admin)).connected.zernio, false);
  await call("keys", { ZERNIO_API_KEY: "test-private-key" }, admin);
  const cfg = await call("clients", null, admin);
  assert.equal(cfg.connected.zernio, true);
  assert.equal(JSON.stringify(cfg).includes("test-private-key"), false);
  const batch = await change(
    "import",
    { rows: [draft, { ...draft, caption: "Second post" }], review: true },
    token,
  );
  assert.deepEqual(
    batch.posts.slice(0, 2).map((p) => p.status),
    ["In review", "In review"],
  );
  const monthly = {
    month: "2099-01",
    hour: "10:30",
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    target: 6,
  };
  const input = {
    monthly,
    rows: [
      {
        caption: "Winter sale",
        when: "2099-01-04T10:30",
        accounts: ["instagram"],
        media: draft.media,
      },
    ],
    review: true,
  };
  await change("import", input, token, 403);
  const incomplete = {
    ...input,
    rows: [
      {
        ...input.rows[0],
        when: "2099-01-05T10:30",
        caption: "Sale [add details]",
      },
    ],
  };
  await change("import", incomplete, admin, 409);
  const placeholder = (await change("import", { ...incomplete, review: false }))
    .posts[0];
  assert.equal(placeholder.status, "Draft");
  await change("review", placeholder, admin, 400);
  await change("approve", placeholder, admin, 400);
  const accepted = await change("import", input);
  assert.equal(accepted.posts[0].status, "In review");
  await change("import", input, admin, 409);
  await change(
    "import",
    { ...input, rows: [{ ...input.rows[0], when: "2099-01-06T10:30" }] },
    admin,
    409,
  );
  assert.equal(
    (await call("client/a", null, admin)).posts.length,
    accepted.posts.length,
  );
  await change("revoke");
  await call("client/a", null, token, 403);
  // The provider's changed workspace zone must not reinterpret existing drafts.
  const reportPath = "agency/analytics/2025-11?client=a";
  await call(reportPath, null, admin, 409);
  const block = path.join(dir, "private/state.tmp");
  mkdirSync(block);
  const approval = await call("agency/sync-impact", null, admin);
  assert.deepEqual(approval.sources, { zuops: true, zernio: true });
  await call("sync", confirm(approval), admin, 500);
  assert.equal(
    (await call("agency/analytics/2025-11", null, admin)).postsSyncedAt,
    null,
  );
  await call(reportPath, null, admin, 409);
  rmSync(block, { recursive: true });
  await call(
    "sync",
    confirm(await call("agency/sync-impact", null, admin)),
    admin,
  );
  const imported = await call(reportPath, null, admin);
  assert.ok(imported.postsSyncedAt);
  assert.equal(imported.report.label, "Acme LLC");
  assert.equal(imported.report.zone, "America/Phoenix");
  assert.equal(imported.report.published, 1);
});

test(
  "split import and local review survive a complete server restart",
  { timeout: 20000 },
  async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), "sdm-restart-"));
    const data = path.join(dir, "private");
    mkdirSync(data, { mode: 0o700 });
    let server;
    t.after(async () => {
      await server?.stop();
      rmSync(dir, { recursive: true, force: true });
    });
    const snapshot = {
      ...seed,
      accounts: [
        ...seed.accounts,
        {
          id: "page",
          platform: "facebook",
          profileId: "one",
          status: "connected",
        },
      ],
      posts: undefined,
      postFiles: seed.posts.map((p, i) => "history-" + i),
      postCount: seed.posts.length,
    };
    writeFileSync(path.join(data, "import.json"), JSON.stringify(snapshot));
    snapshot.postFiles.forEach((name, i) => {
      assert.match(name, /^history-\d+$/);
      const file = path.join(data, name + ".json");
      writeFileSync(file, JSON.stringify([seed.posts[i]]));
    });
    let cookie;
    async function get(route, body) {
      const res = await fetch(
        "http://127.0.0.1:" + server.port + "/api/" + route,
        {
          method: body ? "POST" : "GET",
          headers: {
            "x-sdm": "1",
            "content-type": "application/json",
            cookie: cookie || "",
          },
          body: JSON.stringify(body),
        },
      );
      assert.equal(res.status, 200);
      if (route === "login")
        cookie = res.headers.get("set-cookie").split(";")[0];
      return res.json();
    }
    async function start() {
      server = await testApi(dir);
      await get("login", { password: "temporary-test" });
    }
    await start();
    const id = snapshot.workspaces[0].id;
    const draft = (
      await get("change/" + id, {
        action: "review",
        input: {
          caption: "Isolated local restart check",
          media: [],
          accounts: ["page"],
          when: "",
        },
      })
    ).posts[0];
    await server.stop();
    await start();
    const clients = (await get("clients")).clients.filter((c) => !c.demo);
    const posts = [];
    for (const client of clients)
      posts.push(...(await get("client/" + client.id)).posts);
    assert.equal(posts.length, snapshot.postCount + 1);
    assert.equal(
      new Set(posts.filter((p) => p.remote).map((p) => p.id)).size,
      snapshot.postCount,
    );
    assert.equal(posts.find((p) => p.id === draft.id)?.status, "In review");
    assert.equal(posts.find((p) => p.id === draft.id)?.caption, draft.caption);
    t.diagnostic(
      snapshot.postCount + " imported posts and one review post recovered",
    );
  },
);

test("prepared content can reference local photos, remote images and unscheduled captions", () => {
  const batch = parsePostSheet(
    'caption,image_url,image_file,date,time\n"Hello, world",,ad.webp,2030-02-28,09:15\nToday,https://example.org/image.jpeg,,,',
  );
  assert.equal(batch.length, 2);
  assert.deepEqual(batch[0], {
    caption: "Hello, world",
    file: "ad.webp",
    when: "2030-02-28T09:15",
    media: [],
  });
  assert.deepEqual(batch[1].media, ["https://example.org/image.jpeg"]);
  assert.equal(batch[1].when, "");
  assert.equal(parsePostSheet("caption\nJust text")[0].caption, "Just text");
  assert.equal(
    parsePostSheet("caption\n" + "🌵".repeat(7500))[0].caption.length,
    15000,
  );
  assert.throws(
    () => parsePostSheet("caption\n" + "🌵".repeat(7501)),
    /Row 2 .*15,000-unit limit/,
  );
  assert.throws(
    () => parsePostSheet("caption,date\nHello,2029-02-29"),
    /Row 2/,
  );
  assert.throws(
    () => parsePostSheet("caption,image_file\nHello,../outside.png"),
    /filename/,
  );
  assert.throws(
    () =>
      parsePostSheet("caption,image_url\nHello,http://example.org/image.png"),
    /HTTPS/,
  );
  assert.throws(
    () =>
      parsePostSheet(
        "caption,image_file,image_url\nHello,pic.webp,https://example.org/pic.webp",
      ),
    /either/,
  );
});
