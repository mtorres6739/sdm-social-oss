import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { testApi } from "./fixtures/isolated-api.mjs";
import { defaultKit } from "./client/creative.js";
import {
  designChoices,
  draftMonth,
  planGraphics,
  batchMetadata,
  batchReceipt,
  recordGraphic,
  attachGraphics,
} from "./client/graphic-batch.js";
import { readGraphicImage, readyFonts } from "./client/graphic-load.js";

const month = "2027-03";
const photo = "/media/abc-1.jpg",
  other = "/media/abc-2.jpg";
function fixture(count = 3) {
  return {
    id: "shop",
    name: "Cafe",
    zone: "America/New_York",
    profiles: [],
    accounts: [],
    creativeKit: { ...defaultKit, revision: 4 },
    library: [photo, other],
    posts: Array.from({ length: count }, (_, i) => ({
      id: "p" + i,
      revision: 2,
      version: "v" + i,
      accounts: ["page"],
      status: "Draft",
      caption: "Fresh roast " + i + ". See you there.",
      media: i === 0 ? [photo] : [],
      when: month + "-" + String(i + 1).padStart(2, "0") + "T10:00",
    })),
  };
}
const designs = (c) =>
  planGraphics(c, draftMonth(c, month), month, c.library, "portrait");
function prepare(c) {
  const rows = designs(c).map((row, i) => {
    const url = "/media/aa-" + i + ".jpg";
    c.library.unshift(url);
    recordGraphic(
      c,
      batchReceipt(c, batchMetadata(c, row)),
      "receipt-" + i,
      url,
    );
    return { id: row.target.id, url };
  });
  return { month, rows };
}
test("compare options preserve the design, offer accessible alternatives without photos and avoid identical palettes", () => {
  const c = fixture(),
    { design } = designs(c)[0];
  const original = structuredClone(design);
  const options = designChoices(design, c.creativeKit);
  assert.deepEqual(
    options.map((x) => x.layout),
    ["poster", "split", "type"],
  );
  for (const x of options)
    assert.deepEqual({ ...x, layout: design.layout }, original);
  const plain = { ...design, photo: "", layout: "type" };
  assert.deepEqual(
    designChoices(plain, defaultKit).map((x) => x.reverse),
    [false, true],
  );
  assert.equal(
    designChoices(plain, {
      ...defaultKit,
      accent: defaultKit.primary.toUpperCase(),
    }).length,
    1,
  );
  assert.deepEqual(design, original);
});
test("the client month excludes skipped hours, remote, full, undated, protected and non-draft posts", () => {
  const c = fixture(1);
  for (const row of [
    { id: "" },
    { when: month + "-14T02:30" },
    { when: "" },
    { when: "2027-04-01T00:00" },
    { remote: true },
    { agencyOnly: true },
    { media: Array(10).fill(photo) },
    ...[
      "In review",
      "Changes requested",
      "Approved",
      "Scheduled",
      "Published",
      "Failed",
    ].map((status) => ({ status })),
  ])
    c.posts.push({ ...c.posts[0], id: "excluded", ...row });
  assert.deepEqual(
    draftMonth(c, month).map((p) => p.id),
    ["p0"],
  );
  assert.deepEqual(draftMonth({ ...c, agencyOnly: true }, month), []);
  assert.deepEqual(draftMonth({ ...c, zone: "bad" }, month), []);
});
test("monthly graphics rotate photos, keep attached sources and do not layer over previous batch outputs", () => {
  const c = fixture(4);
  c.posts[0].media = [other];
  c.creativeKit.logo = "/media/aa.jpg";
  c.library.unshift(c.creativeKit.logo);
  prepare(c);
  const rows = designs(c);
  assert.deepEqual(
    rows.map((r) => r.design.photo),
    [other, photo, other, photo],
  );
  assert.deepEqual(
    rows.map((r) => r.design.layout),
    ["poster", "split", "poster", "split"],
  );
  assert.ok(
    designs({ ...c, library: [] }).every((r) => r.design.layout === "type"),
  );
});
test("31 attachments are one draft-only write; every original field is preserved and duplicate confirmation fails", () => {
  const c = fixture(31);
  const input = prepare(c),
    before = structuredClone(c);
  const posts = attachGraphics(c, input);
  assert.deepEqual(c, before);
  for (const [i, p] of posts.entries())
    assert.deepEqual(p, {
      ...c.posts[i],
      revision: 3,
      media: [...c.posts[i].media, input.rows[i].url],
    });
  assert.throws(() => attachGraphics({ ...c, posts }, input), { status: 409 });
  assert.throws(
    () => attachGraphics(c, { month, rows: [...input.rows, input.rows[0]] }),
    /31/,
  );
});
test("one stale or foreign receipt rejects every attachment; recheck kit and latest blocked phrases", () => {
  const original = fixture(),
    input = prepare(original);
  for (const mutate of [
    (c) => c.posts[2].revision++,
    (c) => (c.posts[2].version = "replaced"),
    (c) => (c.posts[2].status = "In review"),
    (c) => (c.posts[2].remote = true),
    (c) => (c.posts[2].media = Array(10).fill(photo)),
    (c) => c.library.shift(),
    (c) => (c.avoidPhrases = "Fresh roast 2"),
    (c, req) => (req.rows[2].url = req.rows[0].url),
    (c, req) => (req.rows[2] = req.rows[1]),
    (c, req) => (req.rows[2].url = photo),
    (c, req) => (req.rows[2] = null),
  ]) {
    const c = structuredClone(original),
      req = structuredClone(input);
    mutate(c, req);
    const before = structuredClone(c);
    assert.throws(() => attachGraphics(c, req), /Graphic 3:/);
    assert.deepEqual(c, before);
  }
  assert.throws(() => attachGraphics(fixture(), input), /saved for this draft/);
  assert.throws(
    () => attachGraphics(original, { ...input, month: "2027-04" }),
    { status: 409 },
  );
  original.creativeKit.revision++;
  assert.throws(() => attachGraphics(original, input), /kit changed/);
});
test("portable replay deduplicates receipts without copying embedded image bytes into them", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => delete globalThis.document,
  );
  const c = fixture(),
    data = "data:image/jpeg;base64," + "a".repeat(1200);
  const row = designs(c)[0],
    receipt = batchReceipt(c, batchMetadata(c, row));
  c.library.unshift(data);
  recordGraphic(c, receipt, null, data);
  c.library.unshift("new image");
  recordGraphic(c, receipt, null, data);
  assert.equal(c.graphicReceipts.length, 1);
  assert.ok(!JSON.stringify(c.graphicReceipts).includes(data));
  const workspace = { clients: [c] };
  const action = {
    action: "attach-graphics",
    input: { month, rows: [{ id: "p0", url: data }] },
  };
  await portableRequest("/api/change/shop", action, workspace);
  assert.deepEqual(c.posts[0].media, [photo, data]);
  await assert.rejects(portableRequest("/api/change/shop", action, workspace), {
    status: 409,
  });
});
test("font stalls release the queue on cancellation and time out only once per pending resource", async () => {
  let done;
  const font = new Promise((resolve) => {
    done = resolve;
  });
  const ctrl = new AbortController();
  const waiting = readyFonts(font, ctrl.signal);
  ctrl.abort();
  await assert.rejects(waiting, /cancelled/);
  await assert.rejects(readyFonts(font, undefined, 8), /Fonts/);
  await assert.rejects(readyFonts(font), /Fonts/);
  done();
  await font;
  await readyFonts(font);
});
test("abandoned and stalled photos release the preview queue", async (t) => {
  let resets = 0;
  globalThis.Image = class {
    removeAttribute(key) {
      assert.equal(key, "src");
      resets++;
    }
  };
  t.after(() => delete globalThis.Image);
  const ctrl = new AbortController();
  const stalled = readGraphicImage(photo, ctrl.signal);
  ctrl.abort();
  await assert.rejects(stalled, /cancelled/);
  await assert.rejects(readGraphicImage(photo, undefined, 8), /timed out/);
  assert.equal(resets, 2);
  assert.equal(await readGraphicImage(null), null);
});
test("synthetic API: exact replay survives response loss; disk failure and role conflicts never publish partial drafts", async (t) => {
  const c = fixture(),
    expires = Date.now() + 60000;
  c.link = { token: "edit", expires };
  c.reviewerLink = { token: "review", expires };
  const dir = mkdtempSync(join(tmpdir(), "sdm-batch-")),
    store = join(dir, "private");
  mkdirSync(store);
  writeFileSync(
    join(store, "state.json"),
    JSON.stringify({ clients: [c, { ...fixture(), id: "other" }] }),
  );
  const api = await testApi(dir);
  t.after(async () => {
    await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  let cookie = "";
  function call(route, body, role) {
    const multipart = body instanceof FormData;
    return fetch("http://127.0.0.1:" + api.port + "/api/" + route, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "x-sdm": "1",
        ...(role ? { "x-client": role } : {}),
        ...(multipart ? {} : { "content-type": "application/json" }),
      },
      body: multipart ? body : JSON.stringify(body),
    });
  }
  cookie = (await call("login", { password: "temporary-test" })).headers
    .get("set-cookie")
    .split(";")[0];
  const read = async (role) =>
    (await call("client/shop", undefined, role)).json();
  const file = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "white" },
  })
    .jpeg()
    .toBuffer();
  const metadata = batchMetadata(c, designs(c)[0]);
  const upload = (info = metadata, role) => {
    const body = new FormData();
    body.set("image", new Blob([file]), "proof.jpg");
    body.set("graphic", JSON.stringify(info));
    return call("media/shop", body, role);
  };
  for (const role of ["edit", "review"])
    assert.equal((await upload(metadata, role)).status, 403);
  assert.equal((await upload({ ...metadata, revision: 0 })).status, 409);
  const block = join(store, "state.tmp");
  mkdirSync(block);
  assert.equal((await upload()).status, 500);
  assert.deepEqual((await read()).library, c.library);
  assert.deepEqual(readdirSync(join(store, "media")), []);
  rmSync(block, { recursive: true });
  const first = await upload();
  assert.equal(first.status, 200);
  const { url } = await first.json();
  assert.equal((await (await upload()).json()).url, url);
  assert.equal((await read()).library.length, 3);
  assert.equal((await read()).graphicReceipts, undefined);
  assert.equal((await read("edit")).batchOutputs, undefined);
  const attach = (role, id = "shop") =>
    call(
      "change/" + id,
      {
        action: "attach-graphics",
        input: { month, rows: [{ id: "p0", url }] },
      },
      role,
    );
  for (const role of ["edit", "review"])
    assert.equal((await attach(role)).status, 403);
  assert.equal((await attach(null, "other")).status, 400);
  mkdirSync(block);
  assert.equal((await attach()).status, 500);
  assert.deepEqual((await read()).posts[0].media, [photo]);
  rmSync(block, { recursive: true });
  assert.equal((await attach()).status, 200);
  assert.equal((await attach()).status, 409);
  const saved = JSON.parse(
    gunzipSync(readFileSync(join(store, "state.json.gz"))),
  );
  assert.deepEqual(saved.clients[0].posts[0], {
    ...c.posts[0],
    media: [photo, url],
    revision: 3,
  });
});
