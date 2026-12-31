import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { testApi } from "./fixtures/isolated-api.mjs";
import {
  currentSchedule,
  pickerMedia,
  imageList,
  imageLimit,
  scheduledImages,
} from "./client/image-actions.js";
import { readScene, drawWithAI, paintScene } from "./client/image-ai.js";
import { defaultKit } from "./client/creative.js";
import { editionIssue } from "./client/network-rules.js";

test("picker includes embedded raster uploads in standalone agency copies only", () => {
  const files = ["png", "jpeg", "webp"].map(
    (type) => "data:image/" + type + ";base64,AAAA",
  );
  const c = {
    library: [
      ...files,
      files[0],
      "data:image/svg+xml;base64,AAAA",
      "blob:temp",
      "https://media.example.test/photo.jpg",
    ],
    posts: [],
  };
  assert.deepEqual(pickerMedia(c, true), files);
  assert.deepEqual(pickerMedia(c), []);
  assert.deepEqual(pickerMedia({ ...c, demo: true, localDemo: true }), [
    "blob:temp",
  ]);
});

const active = {
  id: "image-replace",
  version: "v1",
  revision: 4,
  status: "Scheduled",
  remote: true,
  caption: "Synthetic update",
  media: ["https://media.example.test/img?sig=fixture"],
  when: "2098-05-07T11:30",
  accounts: ["linkedin"],
};
const client = {
  id: "a",
  name: "Sample A",
  zone: "UTC",
  profiles: ["one"],
  library: [],
  posts: [active],
  accounts: [
    {
      id: "linkedin",
      platform: "linkedin",
      profileId: "one",
      status: "connected",
    },
  ],
};
const local = "/media/11111111-1111-4111-8111-111111111111.jpg";
test("image choices preserve the original, target one slot, and never turn a displayed URL into a new asset", () => {
  const before = structuredClone(client);
  assert.deepEqual(scheduledImages(client, active, { index: 0, src: local }), [
    local,
  ]);
  assert.deepEqual(scheduledImages(client, active, { index: -1, src: local }), [
    ...active.media,
    local,
  ]);
  const list = Array.from({ length: 10 }, (_, i) => String(i));
  assert.equal(imageList(list, 8, local)[8], local);
  assert.throws(() => imageList(list, -1, local));
  for (const index of [-2, 0.5, "0", 1])
    assert.throws(() => scheduledImages(client, active, { index, src: local }));
  for (const src of [
    "https://other.example.test/photo.jpg",
    local + "?foo",
    local.replace(".jpg", ".mp4"),
  ])
    assert.throws(() => scheduledImages(client, active, { index: 0, src }));
  for (const change of [
    { version: "v2" },
    { revision: 5 },
    { caption: "Edited" },
    { status: "Draft" },
    { accounts: [] },
    { media: [local] },
    { localReview: true },
    { when: "" },
  ])
    assert.equal(currentSchedule(client, { ...active, ...change }), false);
  for (const change of [
    { posts: [active, active] },
    { matchState: "pending" },
    { calendarCheck: {} },
    { agencyOnly: true },
  ])
    assert.equal(currentSchedule({ ...client, ...change }, active), false);
  assert.match(
    imageLimit(
      { ...client, accounts: [{ id: "linkedin", platform: "googlebusiness" }] },
      active,
      ["x", "y"],
    ),
    /1 image/,
  );
  assert.deepEqual(client, before);
});
const scene = {
  sky: "#778899",
  layers: [
    "hill",
    "peak",
    "disc",
    "wave",
    "star",
    "arch",
    "ring",
    "pine",
    "oval",
  ].map((shape, i) => ({
    shape,
    x: i * 10,
    y: 50,
    width: 17,
    height: 25,
    color: "#113355",
  })),
};
test("on-device AI only accepts bounded scene instructions; the output is drawn without markup or external assets", async () => {
  let released = 0,
    calls = 0;
  const model = {
    async create() {
      return {
        async prompt(brief, options) {
          assert.ok(brief.includes("landscape"));
          assert.ok(options.responseConstraint);
          calls++;
          return JSON.stringify(scene);
        },
        destroy() {
          released++;
        },
      };
    },
  };
  const out = await drawWithAI(
    model,
    "A landscape",
    defaultKit,
    new AbortController().signal,
    () => {},
  );
  assert.deepEqual(out, scene);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    drawWithAI(model, "A landscape", defaultKit, abort.signal, () => {}),
  );
  assert.equal(calls, 1);
  assert.equal(released, 2);
  for (const change of [
    { sky: "url(https://example.test)" },
    { layers: [] },
    { layers: [...scene.layers, ...scene.layers, ...scene.layers] },
  ])
    assert.equal(readScene(JSON.stringify({ ...scene, ...change })), null);
  for (const change of [
    { color: "red" },
    { shape: "script" },
    { x: 150 },
    { y: "4" },
    { height: 0 },
    { width: 3.2 },
  ]) {
    const copy = structuredClone(scene);
    Object.assign(copy.layers[0], change);
    assert.equal(readScene(JSON.stringify(copy)), null);
  }
  let fills = 0;
  const headings = [];
  const ctx = new Proxy(
    {
      measureText: (s) => ({ width: s.length * 20 }),
      fill() {
        fills++;
      },
      fillText(s) {
        headings.push(s);
      },
    },
    {
      get(t, k) {
        return t[k] || (() => {});
      },
    },
  );
  const canvas = { getContext: () => ctx };
  paintScene(
    canvas,
    out,
    { headline: "Thank you", byline: "Sample" },
    "portrait",
  );
  assert.deepEqual([canvas.width, canvas.height, fills], [1080, 1350, 9]);
  assert.deepEqual(headings, ["Thank you", "Sample"]);
});
test("isolated image confirmation: verify bytes and exact schedule before unscheduling only; save a new unapproved draft", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-images-"));
  const c = structuredClone(client);
  c.posts = [
    "replace",
    "append",
    "changed",
    "moved",
    "published",
    "ambiguous",
    "bad-get",
    "bad-receipt",
  ].map((k) => ({
    ...active,
    id: "image-" + k,
    ...(k.startsWith("bad-")
      ? { media: ["/media/22222222-2222-4222-8222-222222222222.jpg"] }
      : {}),
  }));
  c.accounts.push({ id: "no-platform", profileId: "one", status: "connected" });
  c.posts.push({ ...active, id: "image-unknown", accounts: ["no-platform"] });
  c.link = { token: "edit", expires: Date.now() + 3600000 };
  c.reviewerLink = { token: "review", expires: c.link.expires };
  mkdirSync(join(dir, "private"));
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({
      postsSyncedAt: "2026-12-27T00:00:00.000Z",
      clients: [
        c,
        {
          ...client,
          id: "b",
          name: "Other agency",
          accounts: [],
          profiles: [],
          posts: [],
          library: [local],
        },
      ],
    }),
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
  const form = new FormData();
  const photo = await sharp({
    create: { width: 900, height: 900, channels: 3, background: "orange" },
  })
    .png()
    .toBuffer();
  form.append("image", new Blob([photo], { type: "image/png" }), "source.png");
  const { url } = await call("media/a", form);
  const before = await call("client/a");
  assert.equal(before.postImport, "2026-12-27T00:00:00.000Z");
  assert.equal(
    (await call("client/a", undefined, 200, "edit")).postImport,
    undefined,
  );
  const change = (patch = {}, status = 200, role = "") =>
    call(
      "change/a",
      {
        action: "unschedule-image",
        input: {
          ...active,
          zone: c.zone,
          postImport: before.postImport,
          imageChange: { index: 0, src: url },
          ...patch,
        },
      },
      status,
      role,
    );
  await change({}, 403, "edit");
  await change({}, 403, "review");
  await change({ imageChange: { index: 0, src: local } }, 400);
  await change(
    { imageChange: { index: 0, src: "https://files.example.test/1" } },
    409,
  );
  for (const patch of [
    { version: "stale" },
    { revision: 3 },
    { postImport: null },
    { postImport: "2026-12-26T00:00:00.000Z" },
    { id: "image-unknown", accounts: ["no-platform"] },
    { zone: "America/Phoenix" },
    { caption: "other" },
    { when: "" },
  ])
    await change(patch, 409);
  const file = join(dir, "private", url),
    bytes = readFileSync(file);
  writeFileSync(file, Buffer.alloc(bytes.length));
  await change({}, 409);
  writeFileSync(file, bytes);
  assert.equal(calls, 0);
  for (const kind of ["changed", "moved", "published"])
    await change({ id: "image-" + kind }, 409);
  assert.equal(calls, 3);
  await change({ id: "image-ambiguous" }, 502);
  assert.equal(calls, 5);
  await change(
    c.posts.find((p) => p.id === "image-bad-get"),
    409,
  );
  assert.equal(calls, 6);
  await change(
    c.posts.find((p) => p.id === "image-bad-receipt"),
    502,
  );
  assert.equal(calls, 8);
  assert.deepEqual((await call("client/a")).posts, before.posts);
  const after = await change();
  const updated = after.posts.find((p) => p.id === active.id);
  assert.deepEqual(updated.media, [url]);
  assert.deepEqual(
    [
      updated.status,
      updated.localReview,
      updated.version,
      updated.revision,
      updated.when,
    ],
    ["Draft", true, "v2", 5, ""],
  );
  assert.deepEqual(updated.accounts, active.accounts);
  assert.equal(updated.caption, active.caption);
  await change({}, 409);
  const added = await change({
    id: "image-append",
    imageChange: { index: -1, src: url },
  });
  assert.deepEqual(added.posts[0].media, [...active.media, url]);
  assert.match(editionIssue(added, added.posts[0]), /verified/);
  assert.equal(calls, 12);
});
