import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { newClient, addClient, foundAccounts } from "./client-setup.js";
import { refreshMatches } from "./profile-matches.js";
import { directory } from "./providers.js";
import { testApi } from "./fixtures/isolated-api.mjs";

const client = (id, name, accounts = []) => ({
  id,
  name,
  zone: "UTC",
  profiles: [id],
  posts: [],
  accounts,
});
const row = (id, profileId, extra = {}) => ({
  id,
  profileId,
  platform: "instagram",
  username: id,
  status: "connected",
  ...extra,
});

test("a new client needs a distinct name and a real time zone", () => {
  const clients = [
    client("a", "Oak Cafe LLC"),
    { ...client("shared", "Multiple profiles"), agencyOnly: true },
  ];
  assert.deepEqual(
    newClient(clients, { name: "  Pine\nGym ", zone: "America/Denver" }),
    {
      name: "Pine Gym",
      zone: "America/Denver",
    },
  );
  for (const input of [
    null,
    {},
    { name: "x", zone: "UTC" },
    { name: "!!!", zone: "UTC" },
    { name: "a".repeat(101), zone: "UTC" },
    { name: "Pine Gym", zone: "Mars/Base" },
    { name: ["Pine Gym"], zone: "UTC" },
  ])
    assert.throws(() => newClient(clients, input), { status: 400 });
  assert.throws(() => newClient(clients, { name: "oak cafe", zone: "UTC" }), {
    status: 409,
  });
});

test("an unconfirmed or reused profile never becomes a client", () => {
  const db = {
    clients: [client("a", "Oak")],
    profileHistory: [["profile:old", "a"]],
  };
  const before = structuredClone(db);
  const input = { name: "Pine", zone: "UTC" };
  for (const profile of [undefined, {}, { id: 4 }, { id: "a" }, { id: "old" }])
    assert.throws(() => addClient(db, input, profile), { status: 502 });
  const next = addClient(db, input, { id: "b" });
  assert.deepEqual(db, before);
  assert.deepEqual(next.db.profileHistory.at(-1), ["profile:b", "b"]);
  // It stays an ordinary, unpaused client when the saved data is reloaded.
  refreshMatches(next.db);
  assert.equal(next.db.clients[1].matchState, undefined);
});

test("checking accounts only adds or updates this client's own; moves and matched groups need the full sync", () => {
  const a = client("a", "Oak", [row("one", "a"), row("gone", "a")]);
  const b = client("b", "Pine", [row("pine", "b")]);
  const db = { clients: [a, b], profileHistory: [["account:lent", "b"]] };
  const before = structuredClone(db);
  const result = foundAccounts(db, a, [
    row("one", "a", { needsReconnection: true, username: "renamed" }),
    row("new", "a"),
    row("other", "b"),
  ]);
  assert.deepEqual(db, before);
  assert.deepEqual(
    result.added.map((x) => x.id),
    ["new"],
  );
  assert.deepEqual(
    result.accounts.map((x) => [x.id, x.status]),
    [
      ["one", "Reconnect"],
      ["gone", "connected"],
      ["new", "connected"],
    ],
  );
  assert.equal(result.accounts[0].username, "one");
  for (const id of ["pine", "lent"])
    assert.throws(() => foundAccounts(db, a, [row(id, "a")]), { status: 409 });
  assert.throws(() => foundAccounts(db, a, [row("x", "a"), row("x", "a")]), {
    status: 502,
  });
  for (const patch of [
    { matchState: "confirmed" },
    { demo: true },
    { agencyOnly: true },
    { profiles: [] },
  ])
    assert.throws(() => foundAccounts(db, { ...a, ...patch }, []), {
      status: 409,
    });
});

test("without ZUOPS, profiles that share a name stay separate, keep their labels and are never put on hold", () => {
  const profile = (id, name = "Oak Cafe") => ({ id, name });
  const sync = (profiles, accounts, before = { clients: [] }) => {
    const db = {
      clients: directory(
        { workspaces: [], profiles, accounts, posts: [] },
        [],
        new Map(),
        before.clients,
      ).filter((c) => !c.demo),
      profileHistory: before.profileHistory || [],
      matchSets: before.matchSets || [],
    };
    return refreshMatches(db, true, new Set(), before);
  };
  const look = (db) =>
    db.clients.map((c) => [c.id, c.name, c.accounts.length, c.matchState]);
  // The one in use gets the plain name, even if it is newer.
  const profiles = [profile("1"), profile("2"), profile("3", "Pine Gym")];
  const first = sync(profiles, [row("ig", "2")]);
  assert.deepEqual(look(first), [
    ["1", "Oak Cafe (2)", 0, undefined],
    ["2", "Oak Cafe", 1, undefined],
    ["3", "Pine Gym", 0, undefined],
  ]);
  assert.deepEqual(first.matchSets, []);
  // The labels never swap, whatever is connected or listed first later.
  const more = [row("ig", "2"), row("fb", "1"), row("x", "1")];
  for (const list of [profiles, [...profiles].reverse()])
    assert.deepEqual(
      Object.fromEntries(
        sync(list, more, first).clients.map((c) => [c.id, c.name]),
      ),
      { 1: "Oak Cafe (2)", 2: "Oak Cafe", 3: "Pine Gym" },
    );
  // Once the twin is gone or renamed, the number goes too.
  assert.deepEqual(look(sync([profile("1")], [], first)), [
    ["1", "Oak Cafe", 0, undefined],
  ]);
  // Earlier versions merged the two and paused them for good. Restarting must
  // not release them while one client still holds both; a sync separates them.
  const stuck = {
    clients: [
      {
        ...client("2", "Oak Cafe", [row("ig", "2"), row("fb", "1")]),
        profiles: ["2", "1"],
        matchState: "review",
        link: { token: "both", expires: 9e15 },
      },
    ],
    profileHistory: [
      ["profile:2", "2"],
      ["profile:1", "2"],
      ["account:ig", "2"],
      ["account:fb", "2"],
    ],
    matchSets: [{ members: ["2"], pairs: [], state: "review" }],
  };
  refreshMatches(stuck);
  assert.equal(stuck.clients[0].matchState, "review");
  const fresh = sync(
    [profile("1"), profile("2")],
    [row("ig", "2"), row("fb", "1")],
    stuck,
  );
  for (const c of fresh.clients)
    if (c.id === "2")
      Object.assign(c, { link: stuck.clients[0].link, matchState: "review" });
  const split = refreshMatches(
    {
      ...fresh,
      profileHistory: stuck.profileHistory,
      matchSets: stuck.matchSets,
    },
    true,
    new Set(),
    stuck,
  );
  assert.deepEqual(
    split.clients.map((c) => [c.id, c.name, c.profiles, c.matchState, c.link]),
    [
      ["1", "Oak Cafe (2)", ["1"], undefined, undefined],
      ["2", "Oak Cafe", ["2"], undefined, undefined],
    ],
  );
  // An account moved in Zernio: nobody is paused, but old links stop working.
  const linked = structuredClone(first);
  for (const c of linked.clients) c.link = { token: c.id, expires: 9e15 };
  const moved = refreshMatches(
    {
      ...linked,
      clients: linked.clients.map((c) => ({
        ...c,
        accounts: c.id === "3" ? [row("ig", "3")] : [],
      })),
    },
    true,
    new Set(),
    linked,
  );
  assert.deepEqual(
    moved.clients.map((c) => [c.id, !!c.link, c.matchState]),
    [
      ["1", true, undefined],
      ["2", false, undefined],
      ["3", false, undefined],
    ],
  );
  assert.equal(new Map(moved.profileHistory).get("account:ig"), "3");
});
test("with ZUOPS, a shared name still needs a person to confirm who owns what", () => {
  const db = {
    clients: directory(
      {
        workspaces: [{ id: "w", name: "Oak Cafe" }],
        profiles: [
          { id: "1", name: "Oak Cafe" },
          { id: "2", name: "Oak Cafe LLC" },
        ],
        accounts: [row("ig", "1")],
        posts: [],
      },
      [],
    ).filter((c) => !c.demo),
  };
  refreshMatches(db, true);
  assert.deepEqual(
    db.clients.map((c) => [c.id, c.name, c.profiles, c.matchState]),
    [["w", "Oak Cafe", ["1", "2"], "review"]],
  );
});

test("isolated API: add a client, invite, bring in its account, and keep it all after a full sync", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-setup-"));
  mkdirSync(join(dir, "private"));
  const seeded = client("one", "Acme");
  seeded.link = { token: "edit", expires: Date.now() + 360000 };
  writeFileSync(
    join(dir, "private/state.json"),
    JSON.stringify({ clients: [seeded] }),
  );
  const api = await testApi(dir, { traceProviders: true });
  t.after(async () => {
    await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  let cookie = "",
    calls = 0;
  api.child.on("message", (m) => {
    if (m === "mock-fetch") calls++;
  });
  async function call(path, body, status = 200, token = "") {
    const r = await fetch("http://127.0.0.1:" + api.port + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "x-sdm": "1",
        "content-type": "application/json",
        ...(token ? { "x-client": token } : { cookie }),
      },
      body: body && JSON.stringify(body),
    });
    if (path === "login") cookie = r.headers.get("set-cookie").split(";")[0];
    const data = await r.json();
    assert.equal(r.status, status, data.message || path);
    return data;
  }
  const harbor = { name: "Harbor Coffee", zone: "America/New_York" };
  await call("agency/clients", harbor, 403);
  await call("agency/clients", harbor, 403, "edit");
  await call("login", { password: "temporary-test" });
  assert.match(
    (await call("agency/clients", harbor, 409)).message,
    /Connect Zernio/,
  );
  await call("change/one", { action: "accounts" }, 409);
  assert.equal(calls, 0);
  await call("keys", { ZERNIO_API_KEY: "test-private-key" });
  calls = 0;
  await call("agency/clients", { ...harbor, zone: "Nowhere" }, 400);
  await call("agency/clients", { ...harbor, name: "ACME, LLC" }, 409);
  await call("change/one", { action: "accounts" }, 403, "edit");
  assert.equal(calls, 0);
  assert.match(
    (await call("agency/clients", { ...harbor, name: "Taken Name" }, 502))
      .message,
    /already exists/,
  );
  await call("agency/clients", { ...harbor, name: "Lost Reply" }, 502);
  assert.equal((await call("clients")).clients.length, 1);

  const { id } = await call("agency/clients", harbor, 201);
  assert.equal(id, "added");
  const roster = (await call("clients")).clients.find((c) => c.id === id);
  assert.equal(roster.name, "Harbor Coffee");
  assert.equal(roster.connected, false);
  const invited = await call("change/added", {
    action: "invite",
    input: { profileId: "added", platform: "facebook" },
  });
  assert.equal(invited.invites[0].url, "https://example.org/invitation");
  const ready = await call("change/added", { action: "accounts" });
  assert.deepEqual(ready.accounts, [
    {
      id: "added-page",
      platform: "facebook",
      profileId: "added",
      displayName: "harborcoffee",
      username: "harborcoffee",
      status: "connected",
    },
  ]);
  assert.deepEqual(ready.invites, []);
  assert.equal(ready.zone, "America/New_York");
  assert.equal(ready.matchState, undefined);
  assert.equal(
    (await call("change/added", { action: "accounts" })).accounts.length,
    1,
  );
  const saved = JSON.parse(
    gunzipSync(readFileSync(join(dir, "private/state.json.gz"))),
  );
  assert.deepEqual(
    saved.profileHistory.filter(([, owner]) => owner === "added"),
    [
      ["profile:added", "added"],
      ["account:added-page", "added"],
    ],
  );
  const impact = await call("agency/sync-impact");
  await call("sync", {
    confirm: true,
    revision: impact.revision,
    expires: impact.expires,
  });
  const synced = await call("client/added");
  assert.equal(synced.name, "Harbor Coffee");
  assert.equal(synced.zone, "America/New_York");
  assert.equal(synced.matchState, undefined);
  assert.deepEqual(synced.accounts, ready.accounts);
  assert.equal(
    (await call("clients")).clients.filter((c) => c.name === "Harbor Coffee")
      .length,
    1,
  );
});
