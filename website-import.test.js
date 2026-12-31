import test from "node:test";
import assert from "node:assert/strict";
import { workerAuthorized } from "./hosted.js";
import {
  startImport,
  claimSites,
  readSite,
  completeSites,
  importStatus,
} from "./website-import.js";
const today = Date.parse("2026-12-29T22:00Z");
const tomorrow = Date.parse("2026-12-30T12:00Z");
const hour = 3600000;
function seed(n = 1) {
  const db = {
    clients: Array.from({ length: n }, (_, i) => ({
      id: String(i),
      workspace: "w" + i,
      website: "https://a" + i + ".example",
      about: "Previous",
      posts: [{ status: "Scheduled" }],
    })),
  };
  startImport(db, db.clients, true, today, true);
  return db;
}
const result = {
  state: "done",
  data: { about: "New", services: "Plumbing", posts: [] },
  readAt: "2026-12-30T12:01Z",
};
test("only the exact worker URL and secret are accepted", () => {
  const req = {
    url: "/api/agency/website-worker",
    headers: { authorization: "Bearer sample" },
    method: "GET",
  };
  assert(workerAuthorized(req, "sample"));
  assert(!workerAuthorized(req, ""));
  assert(!workerAuthorized({ ...req, method: "POST" }, "sample"));
  assert(!workerAuthorized({ ...req, url: "/api/clients" }, "sample"));
  assert(!workerAuthorized(req, "wrong!"));
});
test("33 sites resume in bounded batches and stop after completion", () => {
  const db = seed(33);
  assert.deepEqual(claimSites(db, today), []);
  assert.throws(() => startImport(db, db.clients, true, today));
  for (let i = 0; i < 9; i++) {
    const now = tomorrow + Math.floor(i / 5) * 24 * hour + (i % 5) * 2 * hour;
    const batch = claimSites(db, now);
    assert.equal(batch.length, i === 8 ? 1 : 4);
    assert.deepEqual(claimSites(db, now + 60000), []);
    completeSites(
      db,
      batch.map((j) => ({ lease: j.lease, result })),
      now,
    );
    if (i === 4) assert.deepEqual(claimSites(db, now + hour), []);
  }
  assert.equal(importStatus(db).remaining, 0);
  assert.deepEqual(claimSites(db, tomorrow + 60 * hour), []);
  assert(
    db.clients.every(
      (c) =>
        c.services === "Plumbing" && c.about === "New" && c.posts.length === 1,
    ),
  );
});
test("rejects stale leases and changed sites and keeps edits made during the wait", () => {
  const db = seed(3);
  const jobs = claimSites(db, tomorrow);
  const active = claimSites(db, tomorrow + hour);
  db.clients[0].about = "Manual";
  db.clients[1].website = "https://other.example";
  db.clients[2].workspace = "changed";
  completeSites(
    db,
    jobs.map((j) => ({ lease: j.lease, result })),
  );
  assert(!db.clients[0].services);
  completeSites(
    db,
    active.map((j) => ({ lease: j.lease, result })),
  );
  assert.equal(db.clients[0].about, "Manual");
  assert.equal(db.clients[0].services, "Plumbing");
  assert.deepEqual(
    importStatus(db).jobs.map((j) => j.state),
    ["done", "review", "review"],
  );
  assert(!db.clients[1].services && !db.clients[2].services);
});
test("reads the matching site once, never starts automation, and confirms freshness", async () => {
  const [job] = claimSites(seed(), tomorrow);
  const calls = [];
  const value = {
    website: { url: job.website, status: "ready", read_at: result.readAt },
    knows: { offerings: ["A", "B"] },
  };
  const out = await readSite(job, async (name, args) => {
    assert.equal(name, "social_posting");
    assert.equal(args.workspace_id, "w0");
    calls.push(args.action);
    if (args.action === "read_website") {
      assert.equal(args.start, false);
      assert.equal(args.website, job.website);
    }
    return calls.length > 2
      ? value
      : { website: { status: "ready", read_at: "2025-02-03" } };
  });
  assert.equal(out.data.services, "A, B");
  assert.deepEqual(calls, ["overview", "read_website", "overview"]);
  const seen = [];
  assert.equal(
    (
      await readSite(job, async (n, args) => {
        seen.push(args.action);
        return value;
      })
    ).state,
    "done",
  );
  assert.deepEqual(seen, ["overview"]);
  value.website.url = "https://different.example";
  assert.equal((await readSite(job, async () => value)).state, "review");
});
test("provider daily limit pauses the queue and retries are finite", async () => {
  const db = seed();
  const [job] = claimSites(db, tomorrow);
  const limit = await readSite(job, async (n, args) => {
    if (args.action === "overview") return {};
    throw Object.assign(Error("Declined"), {
      siteError: "That's enough website reads for today. Try again tomorrow.",
    });
  });
  assert.equal(limit.state, "limit");
  completeSites(db, [{ lease: job.lease, result: limit }], tomorrow);
  assert.deepEqual(claimSites(db, tomorrow + 3 * hour), []);
  for (let i = 0; i < 3; i++) {
    const t = tomorrow + (24 + i) * hour;
    const [retry] = claimSites(db, t);
    completeSites(db, [{ lease: retry.lease, result: { state: "retry" } }], t);
  }
  assert.equal(importStatus(db).jobs[0].state, "review");
  assert.equal(db.clients[0].about, "Previous");
});
