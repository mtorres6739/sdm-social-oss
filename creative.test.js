import test from "node:test";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { testApi } from "./fixtures/isolated-api.mjs";
import { sampleDemo } from "./demo.js";
import { writingBrief } from "./client/brand.js";
import {
  canDesign,
  creditPlan,
  defaultKit,
  graphicIssue,
  graphicMedia,
  initialDesign,
  layouts,
  sizes,
  studioPhotos,
  validatedKit,
  validateGraphic,
} from "./client/creative.js";
import {
  fitLines,
  ink,
  jpegFile,
  paintGraphic,
  saveGraphicSizes,
} from "./client/graphic-render.js";

const photo = "/media/abc-123.jpg";
const other = "/media/bcd-123.jpg";
const account = {
  id: "a",
  name: "Sample shop",
  accounts: [],
  profiles: [],
  posts: [],
  library: [photo],
  services: "Fresh bread, Coffee",
  preferredCta: "Come visit",
};
const post = {
  caption: "Today's special. More in the caption.",
  status: "Draft",
  media: [photo],
};
const design = initialDesign(account, post, [photo]);
const kit = { ...defaultKit, logo: photo, limit: 25 };
test("private brand kit rejects stale revisions, unsupported values and foreign logos", () => {
  const saved = validatedKit(account, { ...kit, injected: "not saved" });
  assert.deepEqual(saved, { ...kit, revision: 1 });
  assert.throws(() => validatedKit({ ...account, creativeKit: saved }, kit), {
    status: 409,
  });
  for (const patch of [
    { font: "constructor" },
    { font: ["sans"] },
    { primary: "red" },
    { accent: "#789" },
    { logo: other },
    { logo: "https://example.com/art.jpg" },
    { logo: "data:image/png;base64,AA" },
    { limit: 1.2 },
    { limit: -1 },
    { limit: 1000001 },
    { limit: "30" },
  ])
    assert.throws(() => validatedKit(account, { ...kit, ...patch }), {
      status: 400,
    });
  assert.ok(
    !writingBrief({ ...account, creativeKit: saved }, "").includes(photo),
  );
  assert.equal(account.creativeKit, undefined);
});

test("local graphics are for agency or practice drafts, not archives, links, provider posts or full drafts", () => {
  assert.ok(canDesign(account, true, {}, post));
  assert.ok(!canDesign(account, false, {}, post));
  assert.ok(!canDesign(account, true, { readOnly: true }, post));
  assert.ok(
    canDesign({ ...account, demo: true }, false, { readOnly: true }, post),
  );
  assert.ok(!canDesign({ ...account, agencyOnly: true }, true, {}));
  for (const change of [
    { agencyOnly: true },
    { remote: true },
    { status: "In review" },
    { status: "Approved" },
    { status: "Scheduled" },
    { status: "Published" },
    { media: Array(10).fill(photo) },
  ])
    assert.ok(!canDesign(account, true, {}, { ...post, ...change }));
});

test("only safe local sources enter designs, and replacing a photo preserves order and source state", () => {
  const c = {
    ...account,
    library: [
      photo,
      "/media/../other.jpg",
      "https://example.test/p.png",
      "data:image/svg+xml;base64,AA",
      "blob:foreign",
    ],
    posts: [{ media: [other] }],
  };
  assert.deepEqual(studioPhotos(c, true), [photo]);
  assert.equal(design.headline, "Today's special.");
  assert.equal(design.cta, account.preferredCta);
  assert.equal(initialDesign(c, post, []).layout, "type");
  assert.equal(
    initialDesign(c, { ...post, caption: "" }, [photo]).headline,
    "Fresh bread",
  );
  const media = [other, photo];
  assert.deepEqual(graphicMedia(media, "new", photo), [other, "new"]);
  assert.deepEqual(graphicMedia(media, "new"), [other, photo, "new"]);
  assert.deepEqual(media, [other, photo]);
  assert.throws(() => graphicMedia(media, photo), /already/);
  assert.throws(() => graphicMedia(Array(10).fill(photo), "new"), /10/);
});

test("image estimates are exact at the client limit, never a payment authorization", () => {
  assert.deepEqual(creditPlan("2.50", 10, 25), { estimate: 25, within: true });
  assert.deepEqual(creditPlan("2.51", 10, 25), {
    estimate: 25.1,
    within: false,
  });
  assert.deepEqual(creditPlan("0.10", 3, 0), { estimate: 0.3, within: false });
  for (const args of [
    ["", 1, 1],
    [0, 1, 5],
    [-2, 2, 3],
    [1, 0, 1],
    [1, 11, 1],
    [1, 1.5, 2],
    ["0.007", 1, 1],
    ["1e6", 1, 2],
    ["1", 1, -3],
  ])
    assert.equal(creditPlan(...args), null);
});

test("studio rechecks the latest rules and revision, never silently truncating graphic text", () => {
  const current = { ...design, revision: 0 };
  assert.doesNotThrow(() => validateGraphic(account, current));
  assert.throws(
    () =>
      validateGraphic({ ...account, creativeKit: { revision: 1 } }, current),
    { status: 409 },
  );
  assert.throws(
    () => validateGraphic({ ...account, avoidPhrases: "special" }, current),
    /blocked/,
  );
  assert.throws(() => validateGraphic(account, null), /details/);
  for (const fields of [
    { headline: "  " },
    { byline: "[name]" },
    { headline: "a".repeat(101) },
    { cta: "z".repeat(43) },
    { detail: "b".repeat(131) },
  ])
    assert.ok(graphicIssue(account, { ...design, ...fields }));
  const ctx = { measureText: (s) => ({ width: s.length * 10 }) };
  assert.throws(
    () => fitLines(ctx, "verylongword", 20, 30, 22, 2, "sans"),
    /fit/,
  );
  assert.deepEqual(fitLines(ctx, "good\nmorning", 80, 30, 22, 2, "sans").rows, [
    "good",
    "morning",
  ]);
});

test("every template paints each size with real copy and contained crops", () => {
  assert.equal(ink("#000000"), "#ffffff");
  assert.notEqual(ink("#ffffff"), "#ffffff");
  for (const layout of Object.keys(layouts))
    for (const [size, { height }] of Object.entries(sizes)) {
      const lines = [],
        crops = [];
      const ctx = {
        fillText: (s, x, y) => {
          assert.ok(x >= 0 && x < 1080 && y > 0 && y < height);
          lines.push(s);
        },
        drawImage: (...a) => crops.push(a),
        measureText: (s) => ({ width: s.length * 20 }),
        createLinearGradient: () => ({ addColorStop() {} }),
      };
      for (const method of [
        "beginPath",
        "roundRect",
        "fill",
        "fillRect",
        "save",
        "restore",
        "stroke",
        "arc",
      ])
        ctx[method] = () => {};
      const canvas = { getContext: () => ctx };
      paintGraphic(
        canvas,
        { ...design, layout, size, position: 100 },
        kit,
        { width: 1400, height: 900 },
        { width: 250, height: 100 },
      );
      assert.equal(canvas.width, 1080);
      assert.equal(canvas.height, height);
      assert.equal(
        lines.join(" "),
        [design.byline, design.headline, design.cta].join(" "),
      );
      assert.equal(crops.length, layout === "type" ? 1 : 2);
      if (layout !== "type") {
        const [, x, y, w, h] = crops[0];
        assert.ok(x >= 0 && y >= 0 && x + w <= 1400.001 && y + h <= 900.001);
      }
    }
});
test("a failed size writes nothing until all renders fit; retries skip completed library saves", async () => {
  const calls = [],
    states = [];
  let fail = true;
  const batch = {
    selected: Object.keys(sizes),
    receipts: {},
    current: () => true,
    render: (key) => key,
    upload: async (key) => {
      calls.push(key);
      if (fail && key === "portrait") throw Error("interrupted");
      return key + ".jpg";
    },
    onSaved: (state) => states.push(state),
  };
  await assert.rejects(
    saveGraphicSizes({
      ...batch,
      render(key) {
        if (key === "story") throw Error("overflow");
        return key;
      },
    }),
    /overflow/,
  );
  assert.deepEqual(calls, []);
  await assert.rejects(saveGraphicSizes(batch), /interrupted/);
  assert.deepEqual(batch.receipts, { square: "square.jpg" });
  fail = false;
  await saveGraphicSizes(batch);
  await saveGraphicSizes({ ...batch, selected: ["portrait"] });
  assert.deepEqual(calls, ["square", "portrait", "portrait", "story"]);
  assert.deepEqual(
    states.map((s) => Object.keys(s).length),
    [1, 2, 3],
  );
});
test("late uploads cannot repopulate a changed design or start the next size", async () => {
  const receipts = {};
  let active = true,
    writes = 0;
  await saveGraphicSizes({
    selected: Object.keys(sizes),
    receipts,
    current: () => active,
    render: (k) => k,
    upload: async () => {
      writes++;
      active = false;
      return "old.jpg";
    },
    onSaved: () => assert.fail("stale receipt"),
  });
  assert.deepEqual(receipts, {});
  assert.equal(writes, 1);
});
test("failed and over-budget JPEG exports do not create files", async () => {
  for (const blob of [
    null,
    { size: 4000000, type: "image/jpeg" },
    { size: 100, type: "image/png" },
  ]) {
    await assert.rejects(
      jpegFile({ toBlob: (fn) => fn(blob) }, "square"),
      /4 MB/,
    );
  }
  const file = await jpegFile(
    { toBlob: (fn) => fn(new Blob(["jpeg"], { type: "image/jpeg" })) },
    "portrait",
  );
  assert.equal(file.name, "graphic-portrait.jpg");
});

test("portable kit changes are atomic and invalid raster uploads leave the library untouched", async (t) => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => delete globalThis.document,
  );
  const c = structuredClone(account),
    ws = { clients: [c] };
  const save = (input) =>
    portableRequest("/api/change/a", { action: "brand", input }, ws);
  await save({ creativeKit: kit });
  await assert.rejects(save({ voice: "not saved", creativeKit: kit }), {
    status: 409,
  });
  assert.equal(c.voice, undefined);
  assert.equal(c.creativeKit.revision, 1);
  t.after(() => delete globalThis.createImageBitmap);
  const data = new FormData();
  data.append(
    "image",
    new Blob(["invalid"], { type: "image/png" }),
    "sample.png",
  );
  globalThis.createImageBitmap = async () => {
    throw Error();
  };
  await assert.rejects(portableRequest("/api/media/a", data, ws), /decode/);
  globalThis.createImageBitmap = async () => ({
    width: 10000,
    height: 4001,
    close() {},
  });
  await assert.rejects(portableRequest("/api/media/a", data, ws), /megapixels/);
  assert.deepEqual(c.library, [photo]);
});

test("isolated API binds brand kits and generated files to their workspace without altering drafts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-graphics-"));
  mkdirSync(join(dir, "private"));
  const editor = { "x-client": "editor" },
    reviewer = { "x-client": "reviewer" },
    expires = Date.now() + 60000;
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({
      clients: [
        {
          ...account,
          posts: [post],
          link: { token: "editor", expires },
          reviewerLink: { token: "reviewer", expires },
        },
        { ...account, id: "b", library: [other] },
        { ...account, id: "archive", agencyOnly: true },
        sampleDemo(),
      ],
    }),
  );
  let server;
  t.after(async () => {
    await server?.stop();
    rmSync(dir, { force: true, recursive: true });
  });
  server = await testApi(dir, { pauseFirstImage: true });
  const base = "http://127.0.0.1:" + server.port;
  const call = (route, headers = {}, body) =>
    fetch(base + "/api/" + route, {
      method: body ? "POST" : "GET",
      headers: {
        "x-sdm": "1",
        ...headers,
        ...(body && !(body instanceof FormData)
          ? { "content-type": "application/json" }
          : {}),
      },
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  const login = await call("login", {}, { password: "temporary-test" });
  const admin = { cookie: login.headers.get("set-cookie").split(";")[0] };
  const change = (id, h, input) =>
    call("change/" + id, h, { action: "brand", input });
  const read = async (id, h) => (await call("client/" + id, h)).json();
  assert.equal(
    (await change("a", { ...admin, ...editor }, { creativeKit: kit })).status,
    403,
  );
  assert.equal((await change("a", admin, { creativeKit: kit })).status, 200);
  assert.equal(
    (await change("a", admin, { creativeKit: kit, voice: "not applied" }))
      .status,
    409,
  );
  assert.equal((await change("b", admin, { creativeKit: kit })).status, 400);
  assert.equal((await read("a", admin)).voice, undefined);
  for (const role of [editor, reviewer])
    assert.ok(!("creativeKit" in (await read("a", { ...role, ...admin }))));
  assert.equal((await read("a", admin)).creativeKit.limit, 25);
  assert.equal(
    (await change("sunny-side", admin, { creativeKit: { ...kit, logo: "" } }))
      .status,
    200,
  );
  assert.equal(
    (await change("sunny-side", {}, { creativeKit: kit })).status,
    403,
  );
  const practice = await read("sunny-side", {});
  assert.equal(practice.localDemo, true);
  assert.equal(practice.creativeKit.limit, 0);
  const bytes = await sharp({
    create: { width: 10, height: 12, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const upload = (id, h, revision = 1, buffer = bytes) => {
    const body = new FormData();
    body.set("image", new Blob([buffer]), "graphic.jpg");
    body.set("graphic", JSON.stringify({ ...design, revision }));
    return call("media/" + id, h, body);
  };
  for (const role of [editor, reviewer])
    assert.equal((await upload("a", { ...admin, ...role })).status, 403);
  assert.equal((await upload("sunny-side", {}, 0)).status, 403);
  assert.equal((await upload("archive", admin)).status, 403);
  assert.equal((await upload("a", admin, 0)).status, 409);
  assert.equal(
    (await change("a", admin, { avoidPhrases: "special" })).status,
    200,
  );
  assert.equal((await upload("a", admin)).status, 400);
  await change("a", admin, { avoidPhrases: "" });
  assert.equal(
    (await upload("a", admin, 1, Buffer.from("broken image"))).status,
    400,
  );
  const gate = once(server.child, "message", {
    signal: AbortSignal.timeout(5000),
  });
  const pending = upload("a", admin);
  try {
    const [message] = await gate;
    assert.equal(message, "image-ready");
    const sync = await call("sync", admin, {});
    assert.match((await sync.json()).message, /Finish the current update/);
    assert.equal((await change("a", admin, { voice: "overlap" })).status, 409);
    assert.equal(
      (await change("b", admin, { voice: "other client" })).status,
      200,
    );
  } finally {
    if (server.child.connected) server.child.send("resume");
  }
  const response = await pending;
  assert.equal(response.status, 200);
  const { url } = await response.json();
  const updated = await read("a", admin);
  assert.deepEqual(updated.library, [url, photo]);
  assert.deepEqual(
    updated.posts.map((p) => [p.caption, p.media, p.status]),
    [[post.caption, post.media, "Draft"]],
  );
  assert.equal(
    (await fetch(base + url, { headers: admin })).headers.get("content-type"),
    "image/jpeg",
  );
  assert.equal((await fetch(base + url, { headers: reviewer })).status, 404);
  assert.equal((await fetch(base + url)).status, 404);
  assert.deepEqual((await read("b", admin)).library, [other]);
});
