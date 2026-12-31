import { randomUUID } from "node:crypto";
import { applyOverview, requireOk as check } from "./providers.js";

const day = 86400000;
const fields = ["about", "services", "voice"];
const pending = (job) => ["waiting", "reading"].includes(job.state);
const nextDay = (time) => (Math.floor(time / day) + 1.5) * day;
const currentClient = (db, job) =>
  db.clients.find(
    (c) =>
      c.id === job.id &&
      !c.demo &&
      !c.agencyOnly &&
      c.workspace === job.workspace &&
      c.website === job.website,
  );
export const atLimit = (message) =>
  /enough website reads for today|daily (?:website )?(?:read )?limit|try again tomorrow/i.test(
    message || "",
  );

export function startImport(
  db,
  clients,
  tomorrow,
  now = Date.now(),
  refresh = false,
) {
  check(
    !db.websiteImport?.jobs.some(pending),
    "A website import is already running.",
    409,
  );
  check(
    clients.length &&
      clients.length <= 100 &&
      new Set(clients.map((c) => c.id)).size === clients.length,
    "Select up to 100 different clients.",
  );
  db.websiteImport = {
    started: now,
    refresh,
    resume: tomorrow ? nextDay(now) : now,
    jobs: clients.map((c) => ({
      id: c.id,
      workspace: c.workspace,
      website: c.website,
      state: "waiting",
      attempts: 0,
      before: Object.fromEntries(fields.map((k) => [k, c[k] ?? ""])),
    })),
  };
}
export function importStatus(db) {
  const queue = db.websiteImport;
  if (!queue) return { jobs: [] };
  return {
    resume: queue.resume,
    jobs: queue.jobs.map(({ id, state, readAt }) => ({ id, state, readAt })),
    remaining: queue.jobs.filter(pending).length,
  };
}
function finish(job, state) {
  job.state = state;
  delete job.before;
  delete job.lease;
}
export function claimSites(db, now = Date.now()) {
  const q = db.websiteImport;
  if (!q || now < q.resume || q.leaseUntil > now || !q.jobs.some(pending))
    return [];
  const today = Math.floor(now / day);
  if (today !== q.day) {
    q.day = today;
    q.count = 0;
  }
  const batch = [];
  for (const job of q.jobs) {
    if (!pending(job)) continue;
    if (
      !currentClient(db, job) ||
      now - q.started > 7 * day ||
      job.attempts >= 3
    ) {
      finish(job, "review");
      continue;
    }
    if (batch.length >= 4 || q.count >= 20) break;
    job.state = "reading";
    job.lease = randomUUID();
    job.attempts++;
    q.count++;
    batch.push({
      id: job.id,
      workspace: job.workspace,
      website: job.website,
      lease: job.lease,
      since: q.started,
    });
  }
  if (batch.length) q.leaseUntil = now + 10 * 60000;
  if (q.count >= 20) q.resume = nextDay(now);
  return batch;
}
function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
// Each lookup is explicitly scoped. Do not resubmit a read if a previous
// invocation already finished at ZUOPS but timed out before saving here.
export async function readSite(job, call) {
  const post = (action, extra = {}) =>
    call("social_posting", { action, workspace_id: job.workspace, ...extra });
  const ready = (v) =>
    v.website?.status === "ready" && Date.parse(v.website.read_at) >= job.since;
  try {
    let result = await post("overview");
    if (
      !ready(result) &&
      !["reading", "pending", "processing"].includes(result.website?.status)
    ) {
      await post("read_website", { website: job.website, start: false });
      result = await post("overview");
    }
    if (!ready(result))
      return {
        state: atLimit(result.website?.error)
          ? "limit"
          : result.website?.status === "failed" && result.website.error
            ? "review"
            : "retry",
      };
    if (host(result.website.url) !== host(job.website))
      return { state: "review" };
    const data = {};
    applyOverview(data, result);
    if (!data.services?.trim()) return { state: "review" };
    return { state: "done", data, readAt: result.website.read_at };
  } catch (e) {
    return { state: atLimit(e.siteError || e.message) ? "limit" : "retry" };
  }
}

export function completeSites(db, results, now = Date.now()) {
  const q = db.websiteImport;
  if (!q) return;
  for (const { lease, result } of results) {
    const job = q.jobs.find((j) => j.state === "reading" && j.lease === lease);
    if (!job) continue;
    const c = currentClient(db, job);
    if (!c || result.state === "review") {
      finish(job, "review");
      continue;
    }
    if (result.state === "done") {
      for (const key of fields) {
        if (
          result.data[key] &&
          (!c[key] || q.refresh) &&
          (c[key] ?? "") === job.before[key]
        )
          c[key] = result.data[key];
      }
      job.readAt = result.readAt;
      finish(job, "done");
    } else {
      if (result.state === "limit") {
        job.attempts--;
        q.resume = nextDay(now);
      }
      delete job.lease;
      if (job.attempts >= 3) finish(job, "review");
      else job.state = "waiting";
    }
  }
}
