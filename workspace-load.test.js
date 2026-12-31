import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import {
  loadWorkspace,
  resumePractice,
  watchAccessLinks,
} from "./client/load-workspace.js";

test("switching roles by fragment on the same page reboots the access scope", () => {
  const browser = tab();
  let handler;
  browser.addEventListener = (event, fn) => {
    assert.equal(event, "hashchange");
    handler = fn;
  };
  watchAccessLinks(browser);
  const base = "https://example.test/approvals";
  const change = (oldHash, newHash) =>
    handler({ oldURL: base + oldHash, newURL: base + newHash });
  change("", "#details");
  assert.equal(browser.location.reloaded, 0);
  change("", "#client=one");
  change("#client=one", "#client=other");
  change("#client=other", "");
  change("", "#connect=test");
  assert.equal(browser.location.reloaded, 4);
});

test("exports retain assets required by the portable build and hosted pooler", () => {
  const asset = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(asset("./client/public/mark.svg"), /<svg\b/);
  assert.match(
    asset("./certs/supabase-ca.crt"),
    /^-----BEGIN CERTIFICATE-----/,
  );
});

function tab() {
  const storage = new Map();
  return {
    location: {
      pathname: "/",
      reloaded: 0,
      reload() {
        this.reloaded++;
      },
    },
    sessionStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  };
}
const missing = async () => {
  throw new TypeError(
    "Failed to fetch dynamically imported module: /assets/app-old.js",
  );
};

test("stale app assets reload once in the same tab and restore practice, not authentication", async () => {
  const browser = tab();
  await loadWorkspace(missing, true, browser);
  assert.equal(browser.location.reloaded, 1);
  assert.equal(resumePractice(browser), true);
  await assert.rejects(loadWorkspace(missing, true, browser), /app-old/);
  assert.equal(browser.location.reloaded, 1);
  await loadWorkspace(async () => {}, true, browser);
  assert.equal(resumePractice(browser), false);
  await loadWorkspace(
    async () => {
      throw Error("Unable to preload CSS for /assets/new.css");
    },
    false,
    browser,
  );
  assert.equal(browser.location.reloaded, 2);
  assert.equal(resumePractice(browser), false);
});
test("no reload loops if storage is denied or a different error occurs", async () => {
  const browser = tab();
  await assert.rejects(
    loadWorkspace(
      async () => {
        throw Error("Invalid workspace");
      },
      false,
      browser,
    ),
    /Invalid workspace/,
  );
  Object.defineProperty(browser, "sessionStorage", {
    get() {
      throw Error("Not available");
    },
  });
  await assert.rejects(loadWorkspace(missing, false, browser), /app-old/);
  assert.equal(resumePractice(browser), false);
  assert.equal(browser.location.reloaded, 0);
});
