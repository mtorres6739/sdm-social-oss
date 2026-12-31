import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { testApi } from "./fixtures/isolated-api.mjs";
import { healthRef } from "./account-health.js";
import {
  prepReadiness,
  previewDrafts,
  recheckDrafts,
  savePrepared,
  prepReceipt,
} from "./content-prep.js";
import { normalized } from "./client/brand.js";
import { copyRows, checkTotals, purposes } from "./client/editorial.js";
import { localSlot } from "./client/planning.js";

const now = new Date("2027-01-31T12:00:00Z");
const auth = { session: "fixture", key: "test-only" };
const client = (n, fields = {}) => ({
  id: "private-" + n,
  workspace: "private-" + n,
  name: "Studio " + n,
  zone: "America/New_York",
  services: "consultations,design,printing",
  voice: "private style",
  audience: "private audience",
  guidelines: "private notes",
  preferredCta: "Ask for a quote.",
  posts: [],
  accounts: [],
  profiles: [],
  ...fields,
});
const post = (status, when, caption = "prior caption") => ({
  id: "secret-post",
  status,
  when,
  caption,
  media: [],
  accounts: [],
  revision: 1,
});
const ref = (c) => healthRef(c.id);
const confirmation = ({ plans, ...body }) => ({ ...body, confirm: true });
const preview = (clients, target = 4, date = now) =>
  previewDrafts({ clients }, target, clients.map(ref), auth, date);
const put = (clients, input, date = now) =>
  savePrepared({ clients }, input, auth, (_, p) => p, date);

test("100 clients: private readiness distinguishes covered, missing services, held and uncertain dates without exposing copy", () => {
  const clients = Array.from({ length: 100 }, (_, i) => client(i));
  clients[0].zone = "Pacific/Kiritimati";
  clients[1].services = " , \u200b ";
  clients[2].posts = [post("Scheduled", "")];
  clients[3].posts = [post("Scheduled", "2027-01-12T10:00")];
  clients[4].posts = [
    { ...post("Scheduled", "2027-02-06T10:00"), agencyOnly: true },
  ];
  clients[5].zone = "bad zone";
  clients[6].matchState = "pending";
  clients[7].reportingHold = true;
  clients[8].profiles = clients[9].profiles = ["shared"];
  clients[10].posts = Array.from({ length: 4 }, (_, i) =>
    post("Draft", "2027-02-03T0" + i + ":00"),
  );
  clients[11].posts = [post("Approved", "2027-02-01T12:00")];
  clients[12].name = clients[13].name = "Same name";
  const db = {
    clients: [
      ...clients,
      client(101, { demo: true }),
      client(102, { agencyOnly: true }),
    ],
  };
  const { rows } = prepReadiness(db, 4, now);
  assert.equal(rows.length, 100);
  assert.equal(rows[0].month, "2027-03");
  assert.equal(rows[1].month, "2027-02");
  assert.equal(rows[1].state, "setup");
  assert.ok(rows[1].missing.includes("core services"));
  assert.equal(rows[6].emptyLibrary, undefined);
  assert.equal(rows[6].missing, undefined);
  assert.equal(rows[10].emptyLibrary, true);
  assert.deepEqual(rows[10].missing, []);
  for (const row of rows.slice(2, 10))
    assert.equal(row.state, "paused", row.name);
  assert.equal(rows[10].state, "covered");
  assert.equal(rows[11].count, 3);
  assert.notEqual(rows[12].name, rows[13].name);
  assert.ok(rows[11].notes.includes("No connected account"));
  assert.doesNotMatch(
    JSON.stringify(rows),
    /consultations|drafts|prior caption|private|secret-post|shared/,
  );
  const result = previewDrafts(db, 4, [rows[11].ref, rows[0].ref], auth, now);
  assert.equal(result.plans[0].drafts.length, 3);
  assert.ok(result.plans[0].drafts.every((d) => d.when > "2027-02-01T23:59"));
  assert.ok(result.plans[1].drafts.every((d) => d.when.startsWith("2027-03")));
  for (const plan of result.plans)
    for (const d of plan.drafts) {
      const slot = localSlot(d.when, plan.zone);
      assert.ok([1, 3, 5].includes(slot.weekday));
      assert.equal(slot.hour, 9);
    }
  assert.doesNotMatch(
    JSON.stringify(result),
    /private|secret-post|prior caption/,
  );
  for (const row of rows.slice(1, 11))
    assert.throws(() => previewDrafts(db, 4, [row.ref], auth, now), {
      status: 409,
    });
  assert.throws(
    () => previewDrafts(db, 4, [rows[0].ref, rows[0].ref], auth, now),
    { status: 400 },
  );
  assert.throws(
    () =>
      previewDrafts(
        db,
        4,
        rows.slice(-11).map((x) => x.ref),
        auth,
        now,
      ),
    { status: 400 },
  );
  assert.throws(() => prepReadiness(db, 5, now), { status: 400 });
  assert.throws(
    () => prepReadiness({ clients: [client(1), client(1)] }, 4, now),
    { status: 409 },
  );
});

test("quality gates: topic history stays local, CTA changes do not reintroduce copy and a constrained topic can displace an earlier angle", () => {
  const c = client(1, {
    services: "design,printing",
    posts: [post("Published", "2027-01-01T11:00", "design")],
  });
  const drafts = preview([c]).plans[0].drafts;
  assert.equal(drafts[0].topic, "printing");
  const body = drafts[0].caption.replace(" " + c.preferredCta, "");
  c.posts.push(
    post(
      "Draft",
      "",
      body.toUpperCase().replaceAll(" ", "   ") + " Other CTA.",
    ),
  );
  c.preferredCta = "";
  assert.ok(
    preview([c]).plans[0].drafts.every(
      (d) => normalized(d.caption) !== normalized(body),
    ),
  );
  c.avoidPhrases = "printing";
  assert.equal(prepReadiness({ clients: [c] }, 4, now).rows[0].state, "setup");
  c.avoidPhrases = "";
  c.services = "[product]";
  assert.equal(prepReadiness({ clients: [c] }, 4, now).rows[0].state, "setup");
  const solo = client(5, { services: "rare service", preferredCta: "" });
  const first = preview([solo], 12).plans[0].drafts;
  solo.posts = first.map((d) => post("Draft", "", d.caption));
  const rest = preview([solo]).plans[0].drafts;
  solo.posts.push(...rest.map((d) => post("Draft", "", d.caption)));
  assert.throws(() => preview([solo]), { status: 409 });
  solo.posts.shift();
  solo.services = "design,printing,editing,rare service";
  const choice = preview([solo]).plans[0].drafts;
  assert.equal(choice[3].caption, first[0].caption);
  assert.notEqual(
    choice[0].caption,
    first[0].caption.replace("rare service", "design"),
  );
  const other = client(6, { services: "private flowers" });
  assert.equal(
    preview([solo, other]).plans[0].drafts[3].caption,
    choice[3].caption,
  );
});

test("inactive dates do not block drafts but ambiguous active dates do; month rollover invalidates a signed proposal", () => {
  const c = client(2, {
    posts: [
      post("Failed", "2030-11-03T01:30"),
      post("Cancelled", "2030-11-03T01:30"),
    ],
  });
  const oct = new Date("2030-10-31T17:00Z");
  assert.equal(preview([c], 4, oct).plans[0].count, 4);
  c.posts[0].status = "In review";
  assert.throws(() => preview([c], 4, oct), { status: 409 });
  c.posts = [];
  const midnight = new Date("2027-02-01T04:59:00Z");
  assert.throws(
    () =>
      put(
        [c],
        confirmation(preview([c], 4, midnight)),
        new Date(+midnight + 65000),
      ),
    { status: 409 },
  );
});

test("confirmation binds all clients, calendar records, account assignment, brand, expiration and session; no partial mutation", () => {
  const a = client(1),
    b = client(2, { posts: [post("Draft", "2027-02-02T12:00")] });
  const clients = [a, b],
    proof = confirmation(preview(clients));
  for (const patch of [
    { id: "private-3" },
    { zone: "America/Chicago" },
    { services: "altered" },
    { voice: "different" },
    { guidelines: "different" },
    { matchState: "review" },
    { profiles: ["new"] },
    { posts: [{ ...b.posts[0], id: "replacement" }] },
    { link: { token: "new" } },
  ]) {
    const changed = [a, { ...b, ...patch }];
    assert.throws(() => put(changed, proof), { status: 409 });
    assert.equal(a.posts.length, 0);
  }
  for (const patch of [
    { target: 8 },
    { refs: [ref(a)] },
    { refs: [ref(b), ref(a)] },
    { expires: proof.expires + 500 },
    { revision: "invalid" },
  ])
    assert.throws(() => put(clients, { ...proof, ...patch }), { status: 409 });
  assert.throws(() => put(clients, proof, new Date(proof.expires)), {
    status: 409,
  });
  assert.throws(
    () =>
      savePrepared(
        { clients },
        proof,
        { ...auth, session: "new" },
        () => {},
        now,
      ),
    { status: 409 },
  );
  for (const patch of [
    { confirm: false },
    { status: "Scheduled" },
    { review: true },
    { accounts: ["new"] },
    { media: [] },
    { rows: [] },
    { plans: [] },
  ]) {
    assert.throws(() => put(clients, { ...proof, ...patch }), { status: 400 });
  }
  const other = client(55);
  const { next, result } = put([...clients, other], proof);
  assert.equal(result.total, 7);
  assert.equal(result.clients, 2);
  assert.equal(next.clients[2], other);
  assert.equal(a.posts.length, 0);
  assert.equal(b.posts.length, 1);
  assert.ok(
    next.clients[0].posts.every(
      (d) =>
        d.monthlyPlan &&
        d.status === "Draft" &&
        !d.accounts.length &&
        !d.media.length,
    ),
  );
  assert.equal(prepReceipt(next, proof.operation, auth).saved, true);
  assert.equal(
    prepReceipt(next, proof.operation, { ...auth, session: "other" }).saved,
    false,
  );
  assert.throws(
    () => savePrepared({ ...next, clients }, proof, auth, (_, v) => v, now),
    { status: 409 },
  );
});

function editable(clients, n = 4, session = auth) {
  return previewDrafts({ clients }, n, clients.map(ref), session, now, true);
}
function checkInput({ plans, context, ...proof }) {
  return { ...proof, copy: copyRows(plans) };
}
const assessCopy = (clients, input) =>
  recheckDrafts({ clients }, input, auth, now);

test("editable plans keep guidance and history private to the selection, balance four intents and cover 120 text-only slots", () => {
  const clients = Array.from({ length: 10 }, (_, i) =>
    client(i, {
      name: "Same",
      voice: "Voice " + i,
      guidelines: "Guidance " + i,
      serviceArea: "Zone " + i,
    }),
  );
  const batch = editable(clients, 12);
  assert.equal(batch.plans.length, 10);
  for (const [i, p] of batch.plans.entries()) {
    assert.equal(p.guide.voice, clients[i].voice);
    assert.equal(p.guide.guidelines, clients[i].guidelines);
    assert.equal(p.guide.serviceArea, clients[i].serviceArea);
    assert.doesNotMatch(JSON.stringify(p.drafts), /Voice |Guidance |Zone /);
    assert.deepEqual(
      purposes.map((k) => p.drafts.filter((d) => d.purpose === k).length),
      [3, 3, 3, 3],
    );
  }
  assert.doesNotMatch(
    JSON.stringify(prepReadiness({ clients }, 12, now)),
    /Voice |Guidance |Zone /,
  );
  const input = checkInput(batch);
  const { review, edition } = assessCopy(clients, input);
  assert.ok(review && edition);
  const { next, result } = put(clients, { ...input, review, confirm: true });
  assert.equal(result.total, 120);
  assert.equal(result.edition, edition);
  assert.equal(
    next.clients
      .flatMap((c) => c.posts)
      .filter(
        (p) => p.status === "Draft" && !p.accounts.length && !p.media.length,
      ).length,
    120,
  );
  assert.ok(clients.every((c) => !c.posts.length));
});

test("copy checks distinguish blockers and human advice, including raw and normalized placeholders, CTA changes and repeated openings", () => {
  const clients = [client(1, { avoidPhrases: "free", services: "design" })],
    batch = editable(clients),
    input = checkInput(batch);
  const rows = input.copy[0].rows;
  const original = rows[0].caption;
  for (const candidate of [
    "\u200b\u00ad ",
    "  💫 ",
    "ＦＲＥＥ design",
    "Ask about [plan]",
    "Ask about [\u200b]",
    "Ask about ［price］",
  ]) {
    rows[0].caption = candidate;
    const { checks, review, edition } = assessCopy(clients, input);
    assert.ok(checks[0].items[0].blockers.length);
    assert.equal(review, null);
    assert.equal(edition, null);
    assert.throws(() => put(clients, { ...input, review, confirm: true }), {
      status: 409,
    });
  }
  for (const [wording, flag] of [
    ["What have you always wanted to ask about design?", false],
    ["What's the best advice on design?", false],
    ["We always deliver", true],
    ["You never pay", true],
    ["Guaranteed results", true],
    ["Best-rated service", true],
    ["50% off", true],
    ["Only $99", true],
  ]) {
    rows[0].caption = wording;
    const notes = assessCopy(clients, input).checks[0].items[0].advice;
    assert.equal(
      notes.some((s) => s.includes("claim")),
      flag,
    );
  }
  rows[0].caption = "Freedom in design: what is your goal?";
  rows[1].caption = "Freedom in design: what is the price? Only $40!";
  rows[2].caption = "The weather is great today.";
  let result = assessCopy(clients, input);
  assert.ok(result.review);
  const first = result.checks[0].items;
  assert.deepEqual(first[0].blockers, []);
  assert.match(first[1].advice.join(" "), /opening.*claim/);
  assert.match(first[2].advice.join(" "), /topic.*next step/);
  assert.equal(checkTotals(first).blocked, 0);
  rows[3].caption = rows[0].caption + " " + clients[0].preferredCta;
  assert.equal(assessCopy(clients, input).review, null);
  rows[3].caption = "ＦＲＥＥＤＯＭ   in design: what is your goal?";
  assert.equal(assessCopy(clients, input).review, null);
  rows[0].caption = original;
  rows[3].caption =
    original.replace(" " + clients[0].preferredCta, "") + " New CTA!";
  assert.equal(assessCopy(clients, input).review, null);
});

test("edited history check includes retired and excluded templates, not other clients or agency-only records", () => {
  const a = client(1, { services: "design" }),
    b = client(2, { services: "design" });
  const clients = [a, b];
  const template = preview([a]).plans[0].drafts[0].caption.replace(
    " " + a.preferredCta,
    "",
  );
  for (const body of [
    template,
    "Looking at reviews for design? Seek out examples that describe a situation like yours, not just the star rating.",
    "Not sure where to begin with design? Bring a short list of questions and ask for the steps in writing.",
  ]) {
    b.posts = [post("Published", "2026-10-04T11:30", body + " Previous CTA.")];
    a.posts = [{ ...b.posts[0], agencyOnly: true }];
    const input = checkInput(editable(clients));
    for (const caption of [body, body + " Another CTA."]) {
      for (const group of input.copy) {
        for (const [i, row] of group.rows.entries())
          row.caption = i ? "Design #" + i : caption;
      }
      const { checks, review } = assessCopy(clients, input);
      assert.equal(review, null);
      assert.equal(checkTotals(checks[0].items).blocked, 0);
      assert.match(checks[1].items[0].blockers.join(" "), /repeats/);
    }
  }
});

test("checked copy is bound to session, saved evidence, every date, client and caption; cannot confirm a different edition", () => {
  const clients = [client(1), client(2)],
    batch = editable(clients),
    input = checkInput(batch);
  const verify = () => assessCopy(clients, input);
  const original = verify();
  assert.ok(original.review);
  assert.notEqual(original.review, original.edition);
  assert.throws(() => put(clients, { ...input, confirm: true }), {
    status: 400,
  });
  assert.throws(() => put(clients, { ...input, confirm: true, review: null }), {
    status: 409,
  });
  assert.throws(() => assessCopy(clients, checkInput(preview(clients))), {
    status: 409,
  });
  const { copy, ...unsigned } = input;
  assert.throws(() => put(clients, { ...unsigned, confirm: true }), {
    status: 409,
  });
  for (const change of [
    (x) => x.copy.reverse(),
    (x) => x.copy.pop(),
    (x) => x.copy[1].rows.reverse(),
    (x) => x.copy[1].rows.pop(),
    (x) => (x.copy[1].ref = x.copy[0].ref),
    (x) => (x.copy[0].rows[0].status = "Approved"),
    (x) => (x.copy[0].rows[0].caption = "x".repeat(2201)),
    (x) => (x.copy[0].rows[0].caption = null),
    (x) => (x.copy[0].accounts = []),
    (x) => (x.confirm = true),
  ]) {
    const forged = structuredClone(input);
    change(forged);
    assert.throws(() => assessCopy(clients, forged), { status: 400 });
  }
  const different = { ...auth, session: "changed" };
  assert.notEqual(batch.context, editable(clients, 4, different).context);
  assert.equal(batch.context, editable(clients).context);
  assert.throws(() => recheckDrafts({ clients }, input, different, now), {
    status: 409,
  });
  assert.throws(
    () => recheckDrafts({ clients }, input, auth, new Date(input.expires)),
    { status: 409 },
  );
  const row = input.copy[1].rows.at(-1);
  row.caption = "For the second workspace only.\nAsk about printing!";
  const second = verify();
  assert.notEqual(original.edition, second.edition);
  const save = (review) => put(clients, { ...input, confirm: true, review });
  assert.throws(() => save(original.review), { status: 409 });
  const confirmed = save(second.review);
  assert.equal(confirmed.result.edition, second.edition);
  assert.equal(confirmed.next.clients[1].posts.at(-1).caption, row.caption);
  assert.ok(
    !JSON.stringify(confirmed.next.clients[0]).includes("second workspace"),
  );
  assert.equal(
    prepReceipt(confirmed.next, input.operation, auth).edition,
    second.edition,
  );
  assert.throws(
    () =>
      savePrepared(
        confirmed.next,
        { ...input, confirm: true, review: original.review },
        auth,
        () => {},
        now,
      ),
    { status: 409 },
  );
  clients[1].guidelines = "Revised notes";
  assert.notEqual(batch.context, editable(clients).context);
  assert.throws(verify, { status: 409 });
  assert.throws(() => save(second.review), { status: 409 });
  assert.ok(clients.every((c) => !c.posts.length));
});

test("isolated multi-client API: scoped and preview denial, persistence failure, concurrent save, receipt, reviewer visibility, zero external calls", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-prep-"));
  let api;
  t.after(async () => {
    if (api) await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(dir, "private"));
  const a = client(1, {
    link: { token: "editor", expires: Date.now() + 86400000 },
    reviewerLink: { token: "reviewer", expires: Date.now() + 86400000 },
  });
  const b = client(2, { services: "measurements,alterations" });
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({ clients: [a, b, client(3)] }),
  );
  let calls = 0,
    cookie = "";
  async function start(localPreview = false) {
    api = await testApi(dir, { traceProviders: true, localPreview });
    api.child.on("message", (m) => {
      if (m === "mock-fetch") calls++;
    });
  }
  function call(url, body, headers = {}) {
    return fetch("http://127.0.0.1:" + api.port + url, {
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
  const login = async () => {
    cookie = (await call("/api/login", { password: "temporary-test" })).headers
      .get("set-cookie")
      .split(";")[0];
  };
  const root = "/api/agency/content-prep",
    list = root + "?target=4",
    plan = root + "/preview?target=4&refs=" + [a, b].map(ref).join(",");
  const checkPath = root + "/recheck";
  await start(true);
  assert.equal((await call(checkPath, {})).status, 403);
  for (const route of [list, plan])
    assert.equal((await call(route)).status, 403);
  assert.equal((await call(root, { confirm: true })).status, 403);
  await api.stop();
  api = null;
  await start();
  await login();
  const ready = await call(list);
  assert.match(ready.headers.get("cache-control"), /no-store/);
  assert.equal((await ready.json()).rows.length, 3);
  const read = await call(plan);
  assert.match(read.headers.get("cache-control"), /no-store/);
  const batch = await read.json(),
    proof = confirmation(batch);
  assert.equal(batch.plans.length, 2);
  const receipt = root + "/receipt/" + proof.operation;
  for (const scope of [
    { "x-client": "editor" },
    { "x-client": "reviewer" },
    { "x-connection": "test" },
    { cookie: "" },
  ]) {
    for (const route of [list, plan, receipt])
      assert.equal((await call(route, null, scope)).status, 403);
    assert.equal((await call(root, proof, scope)).status, 403);
    assert.equal((await call(checkPath, {}, scope)).status, 403);
  }
  assert.equal((await call(root, { ...proof, review: true })).status, 400);
  const proposal = await (await call(plan + "&edit=1")).json();
  const edited = checkInput(proposal);
  const requests = [];
  for (const word of ["Primary", "Alternative"]) {
    const entry = structuredClone(edited);
    entry.copy[0].rows[0].caption = word + " draft for design.";
    const reply = await call(checkPath, entry);
    assert.equal(reply.status, 200);
    assert.match(reply.headers.get("cache-control"), /no-store/);
    const check = await reply.json();
    assert.ok(check.review && check.edition);
    requests.push({
      check,
      body: { ...entry, review: check.review, confirm: true },
    });
  }
  const editedReceipt = root + "/receipt/" + edited.operation;
  assert.equal((await (await call(editedReceipt)).json()).saved, false);
  const disk = join(dir, "private/state.tmp");
  mkdirSync(disk);
  assert.equal((await call(root, proof)).status, 500);
  assert.equal((await call(root, requests[0].body)).status, 500);
  assert.equal((await (await call(editedReceipt)).json()).saved, false);
  assert.equal((await (await call(receipt)).json()).saved, false);
  for (const c of [a, b])
    assert.equal(
      (await (await call("/api/client/" + c.id)).json()).posts.length,
      0,
    );
  rmSync(disk, { recursive: true });
  const racing = await Promise.all(requests.map((r) => call(root, r.body)));
  assert.deepEqual(racing.map((r) => r.status).sort(), [200, 409]);
  const winner = requests[racing.findIndex((r) => r.ok)];
  const result = await (await call(editedReceipt)).json();
  assert.equal(result.edition, winner.check.edition);
  assert.equal((await (await call(receipt)).json()).saved, false);
  assert.equal(result.total, 8);
  assert.deepEqual(result, await racing.find((r) => r.ok).json());
  const workspace = "/api/client/" + a.id;
  assert.equal(
    (await (await call(workspace, null, { "x-client": "reviewer" })).json())
      .posts.length,
    0,
  );
  const editor = await (
    await call(workspace, null, { "x-client": "editor" })
  ).json();
  assert.equal(editor.posts.length, 4);
  assert.doesNotMatch(
    JSON.stringify(editor),
    /measurements|prepReceipts|alterations/,
  );
  assert.deepEqual(
    editor.posts.map((p) => [p.when, p.caption]),
    winner.body.copy[0].rows.map((p) => [p.when, p.caption]),
  );
  assert.equal(new Set(editor.posts.map((p) => p.id)).size, 4);
  for (const p of editor.posts) {
    assert.equal(p.status, "Draft");
    assert.deepEqual(p.media, []);
    assert.deepEqual(p.accounts, []);
    assert.ok(p.monthlyPlan);
    assert.equal(p.revision, 1);
  }
  await api.stop();
  api = null;
  await start();
  await login();
  assert.equal((await (await call(editedReceipt)).json()).saved, false);
  const after = await (await call(list)).json();
  assert.deepEqual(
    after.rows.map((r) => r.state),
    ["covered", "covered", "ready"],
  );
  assert.equal((await call(root, proof)).status, 409);
  assert.equal(calls, 0);
});
