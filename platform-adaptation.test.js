import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { gunzipSync } from "node:zlib";
import { testApi } from "./fixtures/isolated-api.mjs";
import { adaptCaption, formats } from "./client/platform-copy.js";
import {
  networkRules,
  checkNetwork,
  captionSize,
  contentParts,
  editionIssue,
} from "./client/network-rules.js";
import { paintFit, sourcePhotos, readFitSource } from "./client/fit-images.js";
import {
  referencePost,
  referenceEvidence,
  saveAdditions,
} from "./client/network-additions.js";
import {
  identity,
  savedEditions,
  startEditions,
  blank,
} from "./client/editions.js";

const campaign =
  "Our spring market opens Saturday at 10am. Meet the growers and pick up fresh flowers. Bring your own basket! #ShopLocal";
const photo = "/media/11111111-1111-4111-8111-111111111111.jpg";
const outside = "https://display.example.test/image.jpg";
function workspace() {
  return {
    id: "a",
    name: "Spring farm",
    zone: "UTC",
    profiles: ["p"],
    library: [],
    assetInfo: {},
    accounts: Object.keys(networkRules).map((platform) => ({
      id: platform,
      platform,
      displayName: platform,
      profileId: "p",
      status: "connected",
    })),
    posts: [
      {
        id: "original",
        version: "1",
        remote: true,
        revision: 4,
        status: "Scheduled",
        accounts: ["facebook"],
        caption: campaign,
        when: "2097-05-05T11:00",
        media: [outside],
      },
    ],
  };
}
const payload = (c, rows) => {
  const p = c.posts.find((r) => r.id === "original");
  return { source: identity(p), evidence: referenceEvidence(c, p), rows };
};
const version = (k, caption) => ({ ...blank(k, [k]), caption });

test("every supported platform gets distinct campaign copy, a length target and a compliant image canvas or video requirement", () => {
  const c = workspace(),
    peers = [];
  assert.deepEqual(
    Object.keys(formats).sort(),
    Object.keys(networkRules).sort(),
  );
  for (const [k, { target, size }] of Object.entries(formats)) {
    const rule = networkRules[k];
    assert.ok(target <= rule.limit);
    const { caption } = adaptCaption(c, campaign, k, peers);
    assert.match(caption, /Saturday at 10am/, k);
    assert.ok(captionSize(caption, k) <= target, k);
    assert.ok(
      !peers.some(
        (p) => contentParts(p.caption).body === contentParts(caption).body,
      ),
      k,
    );
    peers.push({ caption });
    if (!rule.photos) {
      assert.equal(size, undefined);
      continue;
    }
    const [width, height] = size;
    c.library = [photo];
    c.assetInfo[photo] = {
      width,
      height,
      bytes: 900000,
      digest: k,
      type: "image",
    };
    assert.deepEqual(checkNetwork(c, { caption, media: [photo] }, k), [], k);
    const calls = [];
    const ctx = {
      fillRect() {},
      save() {},
      restore() {},
      drawImage(...args) {
        calls.push(args);
      },
    };
    const canvas = { getContext: () => ctx };
    paintFit(canvas, { width: 720, height: 480 }, k);
    const [, x, y, w, h] = calls.at(-1);
    assert.deepEqual([canvas.width, canvas.height], size);
    assert.ok(
      x >= -0.01 &&
        y >= -0.01 &&
        x + w <= width + 0.01 &&
        y + h <= height + 0.01 &&
        Math.abs(w / h - 1.5) < 0.001,
    );
  }
  assert.match(
    checkNetwork(
      c,
      { caption: "a".repeat(46), media: [photo] },
      "snapchat",
    ).join(" "),
    /45/,
  );
});
test("adaptation keeps material qualifications and whole URLs or calls for a rewrite", () => {
  const c = workspace();
  for (const k of ["twitter", "threads"]) {
    const limited = adaptCaption(c, "Free delivery.\nFor members.", k);
    assert.match(limited.caption, /For members/);
  }
  const subject = "Free delivery.\nMinimum purchase required.";
  const short = adaptCaption(c, subject, "snapchat");
  assert.ok(
    !short.caption || short.caption.includes("Minimum purchase required"),
  );
  const link = "https://example.test/" + "sample".repeat(55);
  const x = adaptCaption(
    c,
    "Our market opens today. Book for $25 at " + link + " #ad",
    "twitter",
  );
  assert.ok(
    x.caption.includes(link) &&
      x.caption.includes("$25") &&
      x.caption.includes("#ad"),
  );
  assert.ok(captionSize(x.caption, "twitter") < 280);
  assert.equal(
    adaptCaption(c, "Our market opens today. " + link.repeat(10), "bluesky")
      .caption,
    "",
  );
  assert.equal(
    adaptCaption(c, "Private memorial. Please do not bring guests.", "facebook")
      .caption,
    "",
  );
  assert.equal(
    adaptCaption(c, "Nuestro mercado abre hoy.", "threads").caption,
    "",
  );
  assert.equal(adaptCaption(c, "#hello", "linkedin").caption, "");
  assert.equal(
    adaptCaption({ ...c, avoidPhrases: "spring market" }, campaign, "instagram")
      .caption,
    "",
  );
  const one = adaptCaption(c, campaign, "instagram");
  const two = adaptCaption(c, campaign, "instagram", [one], true);
  assert.ok(two.caption && two.caption !== one.caption);
});
test("image fitting uses only client-owned photos in original order, obeys caps and never fetches external media", async (t) => {
  const c = workspace(),
    file = "/media/" + randomUUID() + ".jpg";
  c.library = [file, photo];
  const p = { media: [photo, outside, file] };
  assert.deepEqual(sourcePhotos(c, p, "instagram").media, [photo, file]);
  assert.deepEqual(sourcePhotos(c, p, "googlebusiness").media, [photo]);
  assert.deepEqual(sourcePhotos(c, p, "youtube").media, []);
  const seen = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    seen.push(path);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["x-client"], "scoped");
    return new Response("jpeg", { headers: { "content-type": "image/jpeg" } });
  });
  const options = { token: "scoped", embedded: false };
  await assert.rejects(readFitSource(c, outside, options));
  await assert.rejects(
    readFitSource(c, "/media/" + randomUUID() + ".jpg", options),
  );
  await assert.rejects(
    readFitSource(c, "data:image/svg+xml;base64,AAAA", options),
  );
  assert.equal(seen.length, 0);
  c.assetInfo[photo] = { type: "image", bytes: 4, digest: "changed" };
  await assert.rejects(readFitSource(c, photo, options), /changed/);
  c.assetInfo[photo].digest = createHash("sha256").update("jpeg").digest("hex");
  assert.equal((await readFitSource(c, photo, options)).size, 4);
  assert.deepEqual(seen, [photo, photo]);
  const meta = c.assetInfo[photo];
  delete c.assetInfo[photo];
  await assert.rejects(
    readFitSource(c, photo, {
      ...options,
      metadata: async () => meta,
      expected: "prior",
    }),
    /changed/,
  );
});
test("a booked or published reference never becomes a draft; subsequent edits reserve the source and enforce distinctness", () => {
  for (const status of ["Scheduled", "Published"]) {
    const c = workspace(),
      original = c.posts[0];
    original.status = status;
    const before = structuredClone(original);
    const request = payload(c, [
      version("linkedin", "Read the growers’ story."),
    ]);
    c.posts = saveAdditions(c, request, randomUUID);
    assert.deepEqual(original, before);
    assert.equal(c.posts[1], original);
    const derived = c.posts[0];
    assert.equal(derived.status, "Draft");
    assert.equal(derived.when, "");
    assert.equal(derived.remote, undefined);
    assert.equal(derived.sourcePost, original.id);
    assert.throws(() => saveAdditions(c, request, randomUUID), { status: 409 });
    assert.match(
      editionIssue(c, { ...derived, caption: campaign }),
      /different caption/,
    );
    const extend = (row) =>
      savedEditions(
        c,
        {
          source: identity(derived),
          rows: [...startEditions(c, derived), row],
        },
        randomUUID,
      );
    assert.throws(() => extend(version("facebook", "A different caption")));
    c.posts = extend(version("twitter", "News from the farm."));
    assert.equal(c.posts[1].sourcePost, original.id);
    c.posts = saveAdditions(
      c,
      payload(c, [version("threads", "Which flowers are you looking for?")]),
      randomUUID,
    );
    assert.equal(c.posts.length, 4);
    assert.equal(c.posts[0].edition, derived.edition);
    assert.deepEqual(c.posts.at(-1), before);
    const stale = payload(c, [version("bluesky", "More market news.")]);
    c.accounts = c.accounts.filter((a) => a.id !== "twitter");
    assert.throws(() => saveAdditions(c, stale, randomUUID));
    assert.throws(() => saveAdditions(c, payload(c, stale.rows), randomUUID));
  }
});
test("reject stale sources, contradictory destinations and multi-network duplicates before staging any drafts", () => {
  const c = workspace(),
    p = c.posts[0];
  p.accounts.push("twitter");
  assert.equal(referencePost(c, p), true);
  const base = payload(c, [version("threads", "Bring a friend.")]);
  for (const patch of [
    { revision: 6 },
    { status: "Draft" },
    { localReview: true },
    { when: "" },
    { media: [] },
    { accounts: ["twitter"] },
    { agencyOnly: true },
  ]) {
    const altered = { ...c, posts: [{ ...p, ...patch }] };
    assert.throws(() => saveAdditions(altered, base, randomUUID));
  }
  const before = structuredClone(c);
  for (const row of [
    version("twitter", "Different"),
    version("threads", "Same"),
    version("facebook", "Other"),
    version("linkedin", campaign),
    { ...version("linkedin", "Other"), id: "forged" },
    { ...version("linkedin", "Other"), accounts: ["twitter"] },
  ])
    assert.throws(() =>
      saveAdditions(c, payload(c, [...base.rows, row]), randomUUID),
    );
  assert.deepEqual(c, before);
});
test("agency-only additions revalidate source JPEGs, uploads and family evidence; no provider operations", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-adapt-"));
  mkdirSync(join(dir, "private", "media"), { recursive: true });
  const c = workspace();
  const original = await sharp({
    create: { width: 620, height: 460, channels: 3, background: "green" },
  })
    .jpeg()
    .toBuffer();
  writeFileSync(join(dir, "private", photo), original);
  c.posts[0].media = [photo];
  c.library = [photo];
  const local = {
    ...version("facebook", "Separate local post."),
    status: "Draft",
    id: "local",
    revision: 1,
  };
  const child = {
    ...version("linkedin", "Separate local takeaway."),
    id: "child",
    revision: 1,
    status: "Draft",
    sourcePost: local.id,
    edition: "family",
    editionPlatform: "linkedin",
  };
  c.posts.push(local, child);
  c.link = { token: "edit", expires: Date.now() + 360000 };
  c.reviewerLink = { token: "review", expires: c.link.expires };
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({ clients: [c] }),
  );
  const api = await testApi(dir, { matching: true, traceProviders: true });
  t.after(async () => {
    await api.stop();
    rmSync(dir, { force: true, recursive: true });
  });
  let cookie = "",
    calls = 0;
  api.child.on("message", (m) => {
    if (m === "mock-fetch") calls++;
  });
  async function call(path, body, status = 200, role = "") {
    const form = body instanceof FormData;
    const r = await fetch("http://127.0.0.1:" + api.port + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "x-sdm": "1",
        ...(role ? { "x-client": role } : {}),
        ...(form ? {} : { "content-type": "application/json" }),
      },
      body: form ? body : JSON.stringify(body),
    });
    if (path === "login") cookie = r.headers.get("set-cookie").split(";")[0];
    const data = await r.json();
    assert.equal(r.status, status, data.message || path);
    return data;
  }
  await call("login", { password: "temporary-test" });
  const form = new FormData(),
    generated = await sharp(original)
      .resize(1080, 1350, { fit: "contain" })
      .jpeg()
      .toBuffer();
  form.append(
    "image",
    new Blob([generated], { type: "image/jpeg" }),
    "fit.jpg",
  );
  const { url } = await call("media/a", form);
  const before = await call("client/a");
  const row = {
    ...version("instagram", "Meet the growers. #market"),
    media: [url],
  };
  const input = payload(before, [row]);
  const post = (patch = {}, status, role) =>
    call(
      "change/a",
      { action: "add-networks", input: { ...input, ...patch } },
      status,
      role,
    );
  await post({}, 403, "edit");
  await post({}, 403, "review");
  await post({ fitSources: [[photo, "stale"]] }, 409);
  await post({ rows: [{ ...row, media: [outside] }] }, 400);
  await post({ rows: [{ ...row, media: [photo] }] }, 400);
  const path = join(dir, "private", url),
    saved = readFileSync(path);
  writeFileSync(path, Buffer.alloc(saved.length));
  await post({}, 409);
  writeFileSync(path, saved);
  assert.deepEqual((await call("client/a")).posts, before.posts);
  const fitSources = [
    [photo, createHash("sha256").update(original).digest("hex")],
  ];
  const after = await post({ fitSources });
  assert.deepEqual(after.posts[1], before.posts[0]);
  assert.deepEqual(after.posts[0].media, [url]);
  assert.equal(after.posts[0].status, "Draft");
  assert.equal(after.assetInfo[photo].digest, fitSources[0][1]);
  const persisted = JSON.parse(
    gunzipSync(readFileSync(join(dir, "private/state.json.gz"))).toString(
      "utf8",
    ),
  ).clients.find((r) => r.id === c.id);
  assert.equal(persisted.posts[0].sourcePost, "original");
  assert.deepEqual(persisted.posts[1], c.posts[0]);
  await post({ fitSources }, 409);
  await call(
    "change/a",
    { action: "delete", input: { ...local, revision: 0 } },
    409,
  );
  assert.equal(
    (await call("client/a")).posts.find((p) => p.id === child.id).sourcePost,
    local.id,
  );
  const next = await call("change/a", { action: "delete", input: local });
  assert.ok(!next.posts.some((p) => p.id === local.id));
  const detached = next.posts.find((p) => p.id === child.id);
  assert.equal(detached.sourcePost, undefined);
  assert.equal(detached.edition, child.edition);
  assert.equal(editionIssue(next, detached), "");
  assert.equal(next.posts[0].sourcePost, "original");
  assert.equal(calls, 0);
});

test("an unscheduled source cannot re-split or duplicate active derivatives; archived copies never reserve networks", () => {
  const c = workspace(),
    original = c.posts[0];
  c.posts.push({
    ...original,
    id: "archive",
    sourcePost: original.id,
    agencyOnly: true,
    archivedReview: true,
    status: "Draft",
  });
  c.posts = saveAdditions(
    c,
    payload(c, [version("linkedin", "Meet the farm team.")]),
    randomUUID,
  );
  Object.assign(original, {
    status: "Draft",
    media: [],
    when: "",
    localReview: true,
  });
  assert.throws(
    () =>
      savedEditions(
        c,
        {
          source: identity(original),
          rows: [
            ...startEditions(c, original),
            version("linkedin", "A second LinkedIn version."),
          ],
        },
        randomUUID,
      ),
    /existing platform draft/,
  );
  assert.match(
    editionIssue(c, { ...original, accounts: ["linkedin"] }),
    /Already assigned/,
  );
  assert.match(
    editionIssue(c, { ...original, caption: "Meet the farm team." }),
    /different caption/,
  );
  assert.equal(editionIssue(c, original), "");
});

test("confirmed deletion in practice detaches only the original; derived drafts still edit and enforce sibling rules", async () => {
  const doc = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    const { portableRequest } =
      await import("./client/portable.js?network-delete");
    const c = workspace();
    c.demo = true;
    const source = c.posts[0];
    Object.assign(source, { remote: false, media: [] });
    const drafts = payload(c, [
      version("linkedin", "A professional note."),
      version("threads", "Your thoughts?"),
    ]);
    c.posts = saveAdditions(c, drafts, randomUUID);
    const current = structuredClone(c.posts[0]);
    await portableRequest(
      "/api/change/a",
      { action: "delete", input: source },
      { clients: [c] },
    );
    assert.equal(c.posts.length, 2);
    assert.ok(
      c.posts.every((r) => !r.sourcePost && r.edition === current.edition),
    );
    assert.equal(editionIssue(c, c.posts[0]), "");
    assert.match(
      editionIssue(c, { ...c.posts[0], caption: c.posts[1].caption }),
      /different caption/,
    );
    await portableRequest(
      "/api/change/a",
      {
        action: "draft",
        input: { ...current, caption: "More grower stories." },
      },
      { clients: [c] },
    );
    assert.equal(c.posts[0].sourcePost, undefined);
    assert.equal(editionIssue(c, c.posts[0]), "");
  } finally {
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
  }
});
