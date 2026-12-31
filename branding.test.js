import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { agencyBranding, defaultZone } from "./branding.js";
import { testApi } from "./fixtures/isolated-api.mjs";

test("branding has neutral defaults and accepts only plain labels, a secure portal and a real time zone", () => {
  assert.deepEqual(agencyBranding({}), {
    name: "Your agency",
    operator: "Agency operator",
    homeClient: "",
    connectPortal: "",
  });
  const custom = agencyBranding({
    AGENCY_NAME: "  North\nStudio  ",
    OPERATOR_NAME: "x".repeat(200),
    AGENCY_HOME_CLIENT: "North Studio LLC",
    CONNECT_PORTAL_URL: "https://connect.example.test/start",
  });
  assert.equal(custom.name, "North Studio");
  assert.equal(custom.operator.length, 80);
  assert.equal(custom.connectPortal, "https://connect.example.test/start");
  for (const bad of [
    "http://connect.example.test",
    "javascript:alert(1)",
    "https://user:pass@connect.example.test",
    "nope",
  ])
    assert.equal(agencyBranding({ CONNECT_PORTAL_URL: bad }).connectPortal, "");
  assert.equal(
    defaultZone({ AGENCY_TIME_ZONE: "America/Chicago" }),
    "America/Chicago",
  );
  assert.equal(defaultZone({ AGENCY_TIME_ZONE: "Mars/Base" }), "UTC");
  assert.equal(defaultZone({}), "UTC");
});

test("guests see the agency name only; the home workspace, operator and portal need an agency session", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-branding-"));
  mkdirSync(join(dir, "private"));
  writeFileSync(
    join(dir, ".env"),
    [
      "AGENCY_NAME=North Studio",
      "OPERATOR_NAME=Sam Lee",
      "AGENCY_HOME_CLIENT=North Studio LLC",
      "CONNECT_PORTAL_URL=https://connect.example.test/",
    ].join("\n"),
  );
  const api = await testApi(dir);
  t.after(async () => {
    await api.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = "http://127.0.0.1:" + api.port + "/api/";
  const guest = await (await fetch(base + "clients")).json();
  assert.equal(guest.agency, false);
  assert.deepEqual(guest.branding, { name: "North Studio" });
  const login = await fetch(base + "login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-sdm": "1" },
    body: JSON.stringify({ password: "temporary-test" }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const agency = await (
    await fetch(base + "clients", { headers: { cookie } })
  ).json();
  assert.deepEqual(agency.branding, {
    name: "North Studio",
    operator: "Sam Lee",
    homeClient: "North Studio LLC",
    connectPortal: "https://connect.example.test/",
  });
});

test("private aliases join differently named businesses and malformed files stop the import", () => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-aliases-"));
  try {
    mkdirSync(join(dir, "private"));
    const run = (contents) => {
      if (contents) writeFileSync(join(dir, "private/aliases.json"), contents);
      return execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `import { profileLabel } from ${JSON.stringify(pathToFileURL(resolve("providers.js")).href)};
          console.log(["Oak", "constructor"].map((name) => profileLabel({ id: "p", name })).join("|"));`,
        ],
        { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ).trim();
    };
    assert.equal(run(), "Oak|constructor");
    assert.equal(run('{"Oak":"Oak & Pine"}'), "Oak & Pine|constructor");
    assert.throws(() => run('["Oak"]'), /aliases\.json/);
    assert.throws(() => run('{"Oak":3}'), /aliases\.json/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
