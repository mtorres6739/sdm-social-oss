import { createHmac } from "node:crypto";
import test from "node:test";
import { strict as assert } from "node:assert";
import { testApi } from "./fixtures/isolated-api.mjs";
import path from "node:path";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { serve } from "./hosted.js";
import { Pool } from "pg";

test("an upload denied after storing bytes rolls back without a workspace write", async (t) => {
  const events = [];
  const conn = {
    async query(sql) {
      events.push(sql);
      return { rows: [] };
    },
    release() {
      events.push("released");
    },
  };
  // No connection is made: only a separate module instance sees fake DB settings.
  t.mock.method(Pool.prototype, "connect", async () => conn);
  t.mock.method(Pool.prototype, "query", async () => ({ rows: [] }));
  const env = {
    AGENCY_PASSWORD: process.env.AGENCY_PASSWORD,
    DATABASE_URL: process.env.DATABASE_URL,
  };
  let module;
  try {
    process.env.AGENCY_PASSWORD = "test-only";
    process.env.DATABASE_URL = "postgres://mock.invalid/test";
    module = await import("./hosted.js?upload-rollback");
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  const app = async (req, res) => {
    await module.storeImage("/media/photo.jpg", Buffer.from("synthetic"));
    // Simulate the authorization recheck failing after the object insert.
    res.statusCode = 403;
    res.end("expired");
  };
  app.locals = {
    restore() {},
    snapshot() {
      throw Error("unexpected snapshot");
    },
  };
  await module.serve(
    { url: "/api/media/a", method: "POST", headers: { "x-client": "test" } },
    { statusCode: 200, end: (message) => events.push(message) },
    app,
  );
  assert.equal(
    events.some((sql) => sql.startsWith("INSERT INTO")),
    true,
  );
  assert.equal(events.includes("COMMIT"), false);
  assert.deepEqual(events.slice(-3), ["ROLLBACK", "expired", "released"]);
});

test("slow website reads return their own response without holding the workspace lock", async () => {
  let finish;
  const wait = new Promise((resolve) => {
    finish = resolve;
  });
  const output = [];
  const invoke = (slow) =>
    serve(
      { url: "/api/agency/websites", method: "POST", headers: {} },
      { statusCode: 200, end: (value) => output.push(value) },
      (req, res) => {
        if (slow)
          req.afterCommit = async () => {
            await wait;
            res.end("website result");
          };
        res.end("regular reply");
      },
    );
  const first = invoke(true);
  await invoke(false);
  assert.deepEqual(output, ["regular reply"]);
  finish();
  await first;
  assert.deepEqual(output, ["regular reply", "website result"]);
});

test(
  "Vercel loads demo and routes direct links without public client data",
  { timeout: 20000 },
  async (t) => {
    const config = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
    assert.equal(config.outputDirectory, "dist");
    for (const route of [
      "/dashboard",
      "/analytics",
      "/calendar",
      "/posts",
      "/clients",
      "/settings",
      "/connect",
      "/approvals",
    ]) {
      assert.ok(
        config.rewrites.some(
          (r) =>
            r.destination === "/index.html" &&
            new RegExp("^" + r.source + "$").test(route),
        ),
      );
    }
    assert.ok(
      config.rewrites.some(
        (r) =>
          r.source === "/api/:path*" && r.destination.startsWith("/api/sdm?"),
      ),
    );
    const dir = fs.mkdtempSync(path.join(tmpdir(), "sdm-host-"));
    fs.mkdirSync(path.join(dir, "private"));
    fs.writeFileSync(
      path.join(dir, "private/import.json"),
      JSON.stringify({
        workspaces: [{ id: "private", name: "Private client" }],
        posts: [],
        profiles: [],
        accounts: [],
      }),
    );
    async function start(password, mockStore = false) {
      const { port, stop } = await testApi(dir, {
        hosted: true,
        password,
        mockStore,
      });
      t.after(stop);
      const origin = "http://127.0.0.1:" + port;
      return (path, body, cookie) =>
        fetch(origin + path, {
          method: body ? "POST" : "GET",
          headers: {
            "x-sdm": "1",
            "content-type": "application/json",
            cookie: cookie || "",
          },
          body: body ? JSON.stringify(body) : undefined,
        });
    }
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const guest = await start("");
    const result = await guest(
      "/api/sdm?__sdm_path=api%2Fclients&path=clients",
    );
    assert.equal(result.status, 200);
    const meta = await result.json();
    assert.equal(meta.preview, false);
    assert.equal(meta.agency, false);
    assert.equal(meta.readOnly, true);
    assert.deepEqual(
      meta.clients.map((c) => c.id),
      ["sunny-side"],
    );
    const bakery = await (await guest("/api/client/sunny-side")).json();
    assert.equal(bakery.localDemo, true);
    assert.ok(bakery.posts.length);
    assert.equal(bakery.creativeKit.limit, 0);
    assert.equal(
      (
        await guest("/api/change/sunny-side", {
          action: "brand",
          input: { creativeKit: bakery.creativeKit },
        })
      ).status,
      403,
    );
    assert.equal((await guest("/api/agency/clients")).status, 403);
    const commands = [
      "/api/sdm?__sdm_path=api%2Fagency%2Fexecution",
      "/api/sdm?__sdm_path=api%2Fagency%2Fexecution%2Funknown%2Fpreflight",
      "/api/sdm?__sdm_path=api%2Fclient%2Fprivate&execution=invalid",
      "/api/sdm?__sdm_path=api%2Fagency%2Fscheduling",
      "/api/sdm?__sdm_path=api%2Fagency%2Fscheduling%2Funknown",
      "/api/sdm?__sdm_path=api%2Fagency%2Fscheduling%2Funknown%2Fpreview",
      "/api/sdm?__sdm_path=api%2Fagency%2Fscheduling%2Freceipt%2Fmissing",
      "/api/sdm?__sdm_path=api%2Fclient%2Fprivate&timing=invalid",
      "/api/sdm?__sdm_path=api%2Fagency%2Ffollow-up",
      "/api/sdm?__sdm_path=api%2Fagency%2Ffollow-up%2Funknown%2Foverdue",
      "/api/sdm?__sdm_path=api%2Fclient%2Fprivate&follow=invalid&kind=approved",
      "/api/sdm?__sdm_path=api%2Fagency%2Fapproval-center",
      "/api/sdm?__sdm_path=api%2Fagency%2Fapproval-center%2Funknown",
      "/api/sdm?__sdm_path=api%2Fagency%2Fapproval-center%2Funknown%2Fpreview",
      "/api/sdm?__sdm_path=api%2Fagency%2Fapproval-center%2Freceipt%2Fmissing",
      "/api/sdm?__sdm_path=api%2Fclient%2Fprivate&approval=invalid",
      "/api/sdm?__sdm_path=api%2Fagency%2Fcontent-prep&target=4",
      "/api/sdm?__sdm_path=api%2Fagency%2Fcontent-prep%2Fpreview&target=4",
      "/api/sdm?__sdm_path=api%2Fagency%2Fcontent-prep%2Freceipt%2Fmissing",
      "/api/sdm?__sdm_path=api%2Fagency%2Fcommand-center",
      "/api/sdm?__sdm_path=api%2Fclient%2Fprivate&command=invalid",
    ];
    for (const path of commands) assert.equal((await guest(path)).status, 403);
    const briefPath = "/api/sdm?__sdm_path=api%2Fagency%2Fbrief%2Fprivate%2F7";
    const actionPath = "/api/sdm?__sdm_path=api%2Fclient%2Fprivate&briefDays=7";
    for (const path of [briefPath, actionPath])
      assert.equal((await guest(path)).status, 403);
    const matches = "/api/agency/profile-matches/private";
    assert.equal((await guest(matches)).status, 403);
    assert.equal((await guest("/api/agency/analytics/2026-11")).status, 403);
    assert.equal((await guest("/api/client/private")).status, 403);
    assert.equal(
      (await guest("/api/secure", { password: "cannot-claim-this-host" }))
        .status,
      403,
    );
    assert.equal(
      (await guest("/api/sdm?__sdm_path=media%2Fsecret.jpg")).status,
      404,
    );
    // Without a database nothing can end a session, so nobody may start one.
    const password = "local-test-password";
    const newInstance = await start(password);
    const closed = await newInstance("/api/login", { password });
    assert.equal(closed.status, 503);
    assert.equal(closed.headers.get("set-cookie"), null);
    assert.match((await closed.json()).message, /DATABASE_URL/);
    assert.equal(
      (await (await newInstance("/api/clients")).json()).login,
      false,
    );
    // A cookie in the signed format older versions issued is worthless now.
    const unsigned =
      (Date.now() + 43200000).toString(16).padStart(12, "0") + "a".repeat(64);
    const cookie =
      "sdmsession=" +
      unsigned +
      createHmac("sha256", password)
        .update("SDM read only " + unsigned)
        .digest("hex");
    for (const path of [
      "/api/agency/clients",
      "/api/client/private",
      briefPath,
      actionPath,
      "/api/agency/analytics/2026-11",
    ])
      assert.equal((await newInstance(path, null, cookie)).status, 403);
    // With a database, signing out ends every copy of the session at once.
    const admin = await start(password, true);
    const logged = await admin("/api/login", { password });
    const signed = logged.headers.get("set-cookie").split(";")[0];
    const directory = await (
      await admin("/api/agency/clients", null, signed)
    ).json();
    assert.equal(directory.length, 1);
    assert.equal(directory[0].id, "private");
    for (const path of commands)
      assert.equal((await newInstance(path, null, cookie)).status, 403);
    assert.equal(
      (
        await newInstance(
          "/api/agency/approval-center",
          { confirm: true },
          cookie,
        )
      ).status,
      503,
    );
    assert.equal(
      (await newInstance("/api/agency/follow-up", { checked: true }, cookie))
        .status,
      503,
    );
    assert.equal(
      (await newInstance("/api/agency/scheduling", { confirm: true }, cookie))
        .status,
      503,
    );
    for (const endpoint of ["recheck", "Recheck/"]) {
      const path =
        "/api/sdm?__sdm_path=api%2Fagency%2Fcontent-prep%2F" + endpoint;
      assert.equal((await newInstance(path, {}, cookie)).status, 503);
    }
    const brief = await (await admin(briefPath, null, signed)).json();
    assert.equal(brief.id, "private");
    const action = await (await admin(actionPath, null, signed)).json();
    assert.deepEqual(action.brief, brief);
    assert.equal(action.client.id, "private");
    assert.equal((await newInstance(matches, null, cookie)).status, 403);
    assert.equal(
      (await newInstance(matches, { confirm: true }, cookie)).status,
      503,
    );
    const report = await (
      await admin(
        "/api/sdm?__sdm_path=api%2Fagency%2Fanalytics%2F2026-11&client=private",
        null,
        signed,
      )
    ).json();
    assert.equal(report.report.id, "private");
    assert.equal(report.rows, undefined);
    assert.match(report.preview, /Draft · Not approved/);
    const cycle = await (
      await admin(
        "/api/sdm?__sdm_path=api%2Fagency%2Fanalytics%2Flatest",
        null,
        signed,
      )
    ).json();
    assert.equal(cycle.rows[0].review.state, "blocked");
    assert.match(cycle.rows[0].review.check, /^[a-f0-9]{64}$/);
    assert.equal((await admin("/api/logout", {}, signed)).status, 200);
    assert.equal(
      (await admin("/api/agency/clients", null, signed)).status,
      403,
      "a cookie copied before signing out no longer works",
    );
    assert.equal(
      (
        await newInstance(
          "/api/sdm?__sdm_path=api%2Fagency%2Faudience-readiness",
          null,
          cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await newInstance(
          "/api/sdm?__sdm_path=api%2Fagency%2Fsync-impact",
          null,
          cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await newInstance(
          "/api/sdm?__sdm_path=api%2Fagency%2Freport-exceptions%2Flatest%2Fprivate&check=x",
          null,
          cookie,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await newInstance(
          "/api/sdm?__sdm_path=api%2Fsync",
          { confirm: true, revision: "test", expires: 1 },
          cookie,
        )
      ).status,
      503,
    );
    for (const action of ["approve", "reopen", "export"]) {
      const decision = await newInstance(
        "/api/sdm?__sdm_path=api%2Fagency%2Freports%2F2026-11%2Fprivate",
        { action, revision: "test" },
        cookie,
      );
      assert.equal(decision.status, 503);
    }
    assert.equal(
      (
        await newInstance(
          "/api/change/private",
          { action: "draft", input: { caption: "test" } },
          cookie,
        )
      ).status,
      503,
    );
    assert.equal(
      (
        await newInstance(
          "/api/change/private",
          { action: "brand", input: { creativeKit: bakery.creativeKit } },
          cookie,
        )
      ).status,
      503,
    );
    assert.equal(
      (
        await newInstance(
          "/api/change/sunny-side",
          { action: "brand", input: { creativeKit: bakery.creativeKit } },
          cookie,
        )
      ).status,
      403,
    );
    assert.deepEqual(fs.readdirSync(path.join(dir, "private")), [
      "import.json",
    ]);
  },
);
