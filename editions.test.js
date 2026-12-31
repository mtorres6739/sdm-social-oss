import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import sharp from "sharp";
import { testApi } from "./fixtures/isolated-api.mjs";
import {
  checkNetwork,
  editionIssue,
  editionIssues,
  networkRules,
  publishIssue,
} from "./client/network-rules.js";
import {
  savedEditions,
  startEditions,
  identity,
  blank,
} from "./client/editions.js";
import { videoInfo } from "./post-media.js";
import { reviewDecision } from "./reviewer.js";
import { socials } from "./demo.js";

// Synthetic solid red frame, H.264, no audio, 4s at 30fps; no fixture download.
const clip = gunzipSync(
  Buffer.from(
    "H4sIAAAAAAAAA2NgYFBIK6ksyCzOz2VgYGIA0UBslFiWbJhbYGLIwMBxJTc/v4yBgSEntywjhQEFML9gYOBfwMDIAEIIwIiqCp3vwIAXMDEwsP8rKUrMBrJjSrLBdjJjmga0Fx0QYS9jBtCCBjBXJTWlpBhIy6TmFJcgdIDMZYHqZS/LTclMBDIUclPQ/W4DxB8YQo+AOboZKTlFMJmyzJRUZJVhQH6+R2JeSk4qSA27Ym5mXhqQIVKWCzYU2ZkqKRA5mZSi1DQkb/CUFuUoQNhsD4tLknKA7IPFJcUpSGo2giINR1AAPQ70tgeQ4QETEPUBqjcz0jOy0DM0MFDIyUyqMDIzQdIi8f8/kDQHqnJmTGGQ+/+QQSodSK+56VgQ+PSDIChWGEGEDb+Y7jRGBraM149PKx34++MHSLNAQWJxAdQhICySVFIEDWURFpgFxSXgGIA5uAIc+UAFQI8hi4NsOZGMUFsOEWOBynMxoPJh+phG5UflR+UHXJ4DRDNB+TLAvJ2MUAPL9yCa8QtQrooBAUDioAJOFIiFkLA0EIuM8gctX4oAH1k9sKxPzofGNzANcIISUVJpSkkikI7KTQXTIKCIXMMCa+WixIKCHAYkoJsJqcZVV5bkgwyUTUkEawYnSGBVlwas6gyNQFUdkM+RVpQKrKO5uHKBqoD8hNSOFgbz//8eMv8QOV/9syfrbmDqMtHTE7cLTfe5+XmCRH8sayFLArAajmq9qrNS0c8jmIFtDQPTM9uHMVbV7j+uNzu0gBspONC1RqAdgo6zVHKc6/8thyplPA4U5HOc51TRWg8VAVVsfIzzEkucYCJ3ISLJWSgi4o6zMjxXOGbM9OHI/49qoIDjvDZXQR3t/6hGLsUwcjmGkWuARuZgN/KUqyiGkS8xjHyNYeQHnEbO58M0cr4uupHz9dGNnG2C28ggLEYWYhhZjGFkBW4jp2ExciuGkdsxjNyD28hbWIz8iWHkbwwjH+COHjks0WOLET32GNGjgttIJyxGEpsucRjZhsXI0XQ5mi5H0+VouhxNl4M3XYoh0mX6/3/zBMBSbF8pSJZiiGQZ//9fzwaIiX8oS5XlUBP9///9CJFhcDwIMXIqFiO3IRkAAMNDBnEGEwAA",
    "base64",
  ),
);
function client(id = "a") {
  const post = {
    id: "old",
    status: "Approved",
    revision: 1,
    caption: "Meet our team #Hello",
    media: [],
    when: "2098-06-04T10:30",
    accounts: ["facebook"],
  };
  return {
    id,
    name: "Test " + id,
    zone: "UTC",
    profiles: ["p" + id],
    accounts: socials.map((platform) => ({
      id: platform,
      platform,
      status: "connected",
      profileId: "p" + id,
      displayName: platform,
    })),
    posts: [post],
    library: [],
    assetInfo: {},
  };
}
const add = (c, key, digest, overrides = {}) => {
  c.library.push(key);
  c.assetInfo[key] = {
    digest,
    width: 800,
    height: 800,
    type: "image",
    bytes: 5000,
    ...overrides,
  };
  return key;
};
function series(c) {
  const p = c.posts[0];
  return {
    source: identity(p),
    rows: [
      ...startEditions(c, p),
      {
        ...blank("linkedin", ["linkedin"]),
        caption: "A new perspective #Insight",
      },
    ],
  };
}
test("split in place, not a duplicate; adding a platform keeps an unchanged approval, editing one sibling resets only that sibling", () => {
  const c = client(),
    before = structuredClone(c);
  const posts = savedEditions(c, series(c), randomUUID);
  assert.deepEqual(c, before);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].id, "old");
  assert.equal(posts[0].status, "Approved");
  assert.equal(posts[0].when, before.posts[0].when);
  assert.equal(posts[1].status, "Draft");
  assert.equal(posts[1].when, "");
  assert.ok(posts[0].edition && posts[0].edition === posts[1].edition);
  c.posts = posts;
  c.posts[1].status = "In review";
  c.posts[1].reviewRequestedAt = "2026-01-01T01:01:01Z";
  const rows = startEditions(c, c.posts[1]);
  rows[0].caption = "New thought #Team";
  const next = savedEditions(
    c,
    { rows, source: identity(c.posts[1]) },
    randomUUID,
  );
  assert.equal(next[0].status, "Draft");
  assert.equal(next[0].reviewRequestedAt, undefined);
  assert.equal(next[0].revision, 2);
  assert.deepEqual(next[1], posts[0]);
  const fromShared = startEditions(c, {
    ...posts[0],
    accounts: ["facebook", "linkedin", "threads"],
  });
  assert.deepEqual(
    fromShared.map((r) => r.platform),
    ["facebook", "linkedin", "threads"],
  );
  assert.equal(fromShared[2].caption, "");
  assert.deepEqual(fromShared[2].media, []);
});
test("unassigned and shared originals keep identity, text, date and media only on the primary edition", () => {
  const c = client(),
    source = c.posts[0];
  source.accounts = [];
  source.media = [add(c, "local", "photo")];
  const rows = startEditions(c, {
    ...source,
    accounts: ["facebook", "instagram"],
  });
  assert.deepEqual(rows[0].media, ["local"]);
  assert.equal(rows[0].id, source.id);
  assert.equal(rows[0].when, source.when);
  assert.deepEqual(rows[1], blank("instagram", ["instagram"]));
  rows[1].caption = "View the details #Studio";
  rows[1].media = [add(c, "other", "different")];
  const posts = savedEditions(
    c,
    { source: identity(source), rows },
    randomUUID,
  );
  assert.deepEqual(
    posts.map((p) => p.status),
    ["Draft", "Draft"],
  );
  assert.equal(posts.filter((x) => x.id === source.id).length, 1);
});
test("no copied bodies, overlapping tags, re-ordered photos or renamed video files across the family", () => {
  const c = client(),
    { rows } = series(c);
  const fail = (pattern) =>
    assert.match(editionIssues(c, rows)[1].join(" "), pattern);
  rows[1].caption = "MEET… Our Te\u200bam!!! #Other";
  fail(/different caption/);
  rows[1].caption = "Other details ＃ＨＥＬＬＯ #Else";
  fail(/#hello/);
  rows[1].caption = "#New";
  fail(/beyond hashtags/);
  rows[1].caption = "Original #Work";
  rows[0].media = [add(c, "photo-1", "one"), add(c, "photo-2", "two")];
  rows[1].media = [add(c, "copy", "two"), "photo-1"];
  fail(/different media/);
  rows[0].media = [add(c, "clip-1", "movie", { type: "video", duration: 12 })];
  rows[1].media = [add(c, "clip-2", "movie", { type: "video", duration: 12 })];
  fail(/different media/);
  rows[1].media = [];
  assert.deepEqual(editionIssues(c, rows), [[], []]);
});
test("preserve same-network account order; reject unresolved accounts and duplicate saved identities", () => {
  const c = client();
  c.accounts.push({ platform: "facebook", id: "page2", status: "connected" });
  c.posts[0].accounts = ["page2", "facebook"];
  const input = series(c);
  assert.deepEqual(input.rows[0].accounts, c.posts[0].accounts);
  c.posts = savedEditions(c, input, randomUUID);
  assert.equal(c.posts[0].status, "Approved");
  assert.match(editionIssue(c, { ...c.posts[0], accounts: [] }), /account/);
  assert.match(
    publishIssue(
      { ...c, accounts: [{ id: "x", status: "connected" }] },
      { ...c.posts[0], accounts: ["x"] },
    ),
    /assignments/,
  );
  const source = identity(c.posts[0]),
    rows = startEditions(c, c.posts[0]);
  assert.throws(
    () =>
      savedEditions(
        c,
        { source: { ...source, revision: 0 }, rows },
        randomUUID,
      ),
    { status: 409 },
  );
  c.posts.push({ ...c.posts[0] });
  assert.throws(() => savedEditions(c, { source, rows }, randomUUID), {
    status: 409,
  });
});
test("reject forged siblings, stale edits, omitted members, reused destinations, foreign media and ambiguous identities atomically", () => {
  const c = client();
  c.posts = savedEditions(c, series(c), randomUUID);
  const before = structuredClone(c);
  const source = identity(c.posts[0]);
  for (const patch of [
    (r) => r.pop(),
    (r) => r[1].revision++,
    (r) => delete r[1].id,
    (r) => (r[1].status = "Approved"),
    (r) => (r[1].platform = "facebook"),
    (r) => (r[1].accounts = ["facebook"]),
    (r) => r[1].accounts.push("linkedin"),
    (r) => (r[1].id = "other"),
    (r) => (r[1].caption = "Meet our team"),
    (r) => (r[1].media = ["https://external.invalid/movie.mp4"]),
  ]) {
    const rows = startEditions(c, c.posts[0]);
    patch(rows);
    assert.throws(() => savedEditions(c, { source, rows }, randomUUID));
    assert.deepEqual(c, before);
  }
  c.accounts.push({ ...c.accounts[0] });
  assert.match(
    editionIssue(c, { ...c.posts[0], accounts: [c.accounts[0].id] }),
    /assignments/,
  );
});
test("scheduled sibling stays immutable on caption-only edits; unverified media cannot imply a distinct image", () => {
  const c = client();
  c.posts = savedEditions(c, series(c), randomUUID);
  const locked = c.posts[1];
  Object.assign(locked, {
    remote: true,
    status: "Scheduled",
    media: ["https://example.invalid/unverified.jpg"],
  });
  const rows = startEditions(c, c.posts[0]),
    input = { source: identity(c.posts[0]), rows };
  rows[0].caption = "A new announcement";
  assert.deepEqual(savedEditions(c, input, randomUUID)[1], locked);
  rows[0].media = [add(c, "test", "sample")];
  assert.throws(() => savedEditions(c, input, randomUUID), /unverified/);
  rows[0].media = [];
  rows[1].caption = "altered";
  assert.throws(() => savedEditions(c, input, randomUUID), { status: 409 });
});
test("all eleven platforms have explicit text and media rules; provider-only steps are not marked ready", () => {
  const c = client();
  assert.deepEqual(Object.keys(networkRules).sort(), [...socials].sort());
  const image = add(c, "test.jpg", "photo"),
    video = add(c, "test.mp4", "video", {
      type: "video",
      width: 1080,
      height: 1920,
      duration: 12,
    });
  const issue = (key, media = [], caption = "A story") =>
    checkNetwork(c, { media, caption }, key).join(" ");
  for (const key of socials) {
    const rule = networkRules[key];
    assert.match(issue(key, [], "a".repeat(rule.limit + 1)), /Shorten/);
    assert.equal(!!issue(key), !!rule.required);
    if (rule.clip)
      assert.equal(
        issue(key, [
          key === "twitter"
            ? add(c, "x.mp4", "x", {
                type: "video",
                width: 900,
                height: 900,
                duration: 12,
                fps: 30,
              })
            : video,
        ]),
        "",
      );
    assert.ok(issue(key, [video, image]));
  }
  assert.match(issue("youtube", [image]), /video/i);
  assert.match(issue("twitter", [video]), /1920/);
  assert.equal(issue("bluesky", [], "🌅".repeat(300)), "");
  assert.match(issue("bluesky", [], "👨‍👨‍👧‍👦".repeat(160)), /3,000 bytes/);
  assert.match(
    issue("linkedin", [
      add(c, "tooSmall.mp4", "bad", {
        type: "video",
        width: 128,
        height: 128,
        duration: 10,
      }),
    ]),
    /256/,
  );
  assert.match(issue("threads", [], "Body #yes #no"), /hashtag/);
  assert.match(
    issue("linkedin", [add(c, "small", "small", { width: 400 })]),
    /552/,
  );
  assert.match(
    issue("instagram", [add(c, "wide", "wide", { width: 1800 })]),
    /crop/,
  );
  assert.match(
    issue("bluesky", [add(c, "big", "big", { bytes: 1000001 })]),
    /MB/,
  );
  assert.match(issue("googlebusiness", [video]), /supported/);
  assert.match(
    issue("snapchat", [
      add(c, "short.mp4", "short", { type: "video", duration: 3 }),
    ]),
    /seconds/,
  );
  assert.match(
    publishIssue(c, {
      accounts: ["youtube"],
      media: [video],
      caption: "Ready",
    }),
    /editing and review only/,
  );
  assert.match(
    publishIssue(c, { ...c.posts[0], accounts: ["facebook", "twitter"] }),
    /distinct/,
  );
  assert.match(
    publishIssue(c, { ...c.posts[0], accounts: ["pinterest"], media: [image] }),
    /Zernio/,
  );
});
test("video inspection checks MP4 structure and frame identity, not file extension", () => {
  const verified = videoInfo(clip);
  assert.deepEqual(
    [verified.type, verified.width, verified.height, verified.duration],
    ["video", 360, 640, 4],
  );
  for (const bad of [
    Buffer.from("fake.mp4"),
    clip.subarray(0, clip.length - 100),
    Buffer.alloc(4000001),
  ])
    assert.throws(() => videoInfo(bad), { status: 400 });
});
test("reviewer cannot approve a shared caption, cross-network shared post or missing required asset", () => {
  const c = client();
  c.posts = savedEditions(c, series(c), randomUUID);
  const pending = c.posts[1];
  pending.status = "In review";
  pending.caption = "Meet our team #Changed";
  const decide = () =>
    reviewDecision(c, "approve", {
      id: pending.id,
      revision: pending.revision,
    });
  assert.throws(decide);
  delete pending.edition;
  pending.accounts = ["facebook", "linkedin"];
  assert.throws(decide);
  pending.accounts = ["instagram"];
  assert.throws(decide);
  assert.equal(pending.status, "In review");
});
test("standalone edition saves and edits are atomic; practice cannot approve a shared platform version", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => delete globalThis.document,
  );
  const c = client(),
    db = { clients: [c] },
    save = (action, input) =>
      portableRequest("/api/change/a", { action, input }, db);
  const { posts } = await save("editions", series(c));
  assert.equal(posts.length, 2);
  const before = structuredClone(c);
  await assert.rejects(
    save("draft", { ...posts[0], caption: "A new perspective #Other" }),
    /different caption/,
  );
  assert.deepEqual(c, before);
  await assert.rejects(
    save("import", {
      review: true,
      rows: [{ caption: "body", accounts: ["facebook", "linkedin"] }],
    }),
    /separate/,
  );
  assert.deepEqual(c, before);
});
test("isolated API: linked edits, photo and video swaps, exact revision gates, rollback, role boundaries, no provider calls", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-editions-"));
  let api,
    calls = 0;
  t.after(async () => {
    if (api) await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const c = client();
  c.link = { token: "editor", expires: Date.now() + 3600000 };
  c.reviewerLink = { token: "reviewer", expires: c.link.expires };
  const b = client("b");
  b.accounts.forEach((a) => (a.id += "-b"));
  b.posts = [];
  mkdirSync(join(dir, "private"));
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({ clients: [c, b] }),
  );
  api = await testApi(dir, { traceProviders: true, matching: true });
  api.child.on("message", (m) => {
    if (m === "mock-fetch") calls++;
  });
  const origin = "http://127.0.0.1:" + api.port;
  let cookie = "";
  const call = async (path, body, role = "", status = 200) => {
    const form = body instanceof FormData;
    const r = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "x-sdm": "1",
        ...(form ? {} : { "content-type": "application/json" }),
        ...(role ? { "x-client": role } : {}),
      },
      body: form ? body : JSON.stringify(body),
    });
    assert.equal(
      r.status,
      status,
      path +
        " " +
        (r.status === status ? "" : (await r.clone().text()).slice(0, 160)),
    );
    return r;
  };
  cookie = (await call("/api/login", { password: "temporary-test" })).headers
    .get("set-cookie")
    .split(";")[0];
  const read = async () => await (await call("/api/client/a")).json();
  const change = async (action, input, status, role) =>
    await (await call("/api/change/a", { action, input }, role, status)).json();
  const upload = async (bytes, type, name, status, role) => {
    const form = new FormData();
    form.append("image", new Blob([bytes], { type }), name);
    return (await call("/api/media/a", form, role, status)).json();
  };
  const photo = async (color) =>
    sharp({
      create: { width: 640, height: 640, channels: 3, background: color },
    })
      .png()
      .toBuffer();
  const red = await upload(await photo("red"), "image/png", "first.png"),
    alias = await upload(await photo("red"), "image/png", "renamed.png"),
    blue = await upload(await photo("blue"), "image/png", "second.png");
  assert.equal(red.info.digest, alias.info.digest);
  assert.notEqual(red.info.digest, blue.info.digest);
  const redPath = join(dir, "private", red.url),
    saved = readFileSync(redPath),
    before = await read();
  writeFileSync(redPath, Buffer.alloc(saved.length, 65));
  await change(
    "import",
    {
      review: true,
      rows: [
        { caption: "Unchanged name", media: [red.url], accounts: ["facebook"] },
      ],
    },
    409,
  );
  assert.deepEqual(await read(), before);
  writeFileSync(redPath, saved);
  await upload(Buffer.from("fake"), "video/mp4", "spoof.mp4", 400);
  await upload(clip, "video/mp4", "review.mp4", 403, "editor");
  const video = await upload(clip, "video/mp4", "review.mp4");
  assert.equal(
    (await call(video.url)).headers.get("content-type"),
    "video/mp4",
  );
  await call(video.url, undefined, "reviewer", 404);
  await call(
    "/api/media/a/info/" + video.url.split("/").at(-1),
    undefined,
    "reviewer",
    403,
  );
  const input = series(c);
  input.rows[0].media = [red.url];
  input.rows[1].media = [alias.url];
  await change("editions", input, 400);
  input.rows[1].media = [blue.url];
  await change("editions", input, 403, "reviewer");
  const initial = await read(),
    tmp = join(dir, "private/state.tmp");
  mkdirSync(tmp);
  await change("editions", input, 500);
  await change(
    "import",
    {
      review: true,
      rows: [{ accounts: ["facebook"], caption: "Fail closed" }],
    },
    500,
  );
  assert.deepEqual(await read(), initial);
  rmSync(tmp, { recursive: true });
  const result = await change("editions", input, 200, "editor");
  assert.ok(result.posts.every((p) => p.status === "Draft"));
  await change("editions", input, 409);
  const [first, second] = result.posts;
  await change(
    "review",
    { caption: "Needs an account", accounts: [], media: [red.url] },
    400,
  );
  await change(
    "import",
    {
      review: true,
      rows: [
        {
          accounts: [],
          caption: "No platform",
          media: ["https://outside.invalid/1.jpg"],
        },
      ],
    },
    400,
  );
  await change("draft", { ...second, media: [alias.url] }, 400);
  await change("approve", { ...second, caption: "Meet our team #Fresh" }, 400);
  await change("review", { ...second, caption: "Solid copy #HELLO" }, 400);
  await change("approve", { ...first, accounts: ["facebook", "twitter"] }, 400);
  await change(
    "import",
    {
      review: true,
      rows: [{ caption: "One caption", accounts: ["facebook", "twitter"] }],
    },
    400,
  );
  await call(
    "/api/change/b",
    {
      action: "draft",
      input: { caption: "Foreign", media: [red.url], accounts: ["facebook-b"] },
    },
    "",
    400,
  );
  const review = await change("review", {
    ...second,
    media: [video.url],
    when: "2098-03-01T14:00",
  });
  await call(video.url, undefined, "reviewer");
  const target = review.posts.find((p) => p.id === second.id),
    decision = { id: target.id, revision: target.revision };
  mkdirSync(tmp);
  await change("approve", decision, 500, "reviewer");
  assert.deepEqual(await read(), review);
  rmSync(tmp, { recursive: true });
  const path = join(dir, "private", video.url);
  rmSync(path);
  await change("approve", decision, 409, "reviewer");
  writeFileSync(path, Buffer.alloc(clip.length, 1));
  await change("approve", decision, 409, "reviewer");
  assert.deepEqual(await read(), review);
  writeFileSync(path, clip);
  await change("approve", decision, 200, "reviewer");
  await call(video.url, undefined, "reviewer", 404);
  const approved = (await read()).posts.find((p) => p.id === second.id);
  assert.equal(approved.status, "Approved");
  await change("schedule", approved, 400);
  await api.stop();
  api = null;
  assert.equal(calls, 0);
});
