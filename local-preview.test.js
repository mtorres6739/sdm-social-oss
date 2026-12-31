import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { testApi } from "./fixtures/isolated-api.mjs";

const status = (port, host) =>
  new Promise((resolve, reject) =>
    request(
      { host: "127.0.0.1", port, path: "/api/clients", headers: { host } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    )
      .on("error", reject)
      .end(),
  );

test("a passwordless preview answers this computer only; a password lifts the host check", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sdm-local-preview-"));
  mkdirSync(join(dir, "dist"));
  writeFileSync(join(dir, "dist/index.html"), "<title>Fixture</title>");
  const open = await testApi(dir, { localPreview: true });
  t.after(async () => {
    await open.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(await status(open.port, "localhost:" + open.port), 200);
  assert.equal(await status(open.port, "127.0.0.1:" + open.port), 200);
  assert.equal(await status(open.port, "rebound.example.test"), 403);
  const locked = await testApi(dir);
  t.after(() => locked.stop());
  assert.equal(await status(locked.port, "social.example.test"), 200);
});
