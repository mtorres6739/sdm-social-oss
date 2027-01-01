import { Pool } from "pg";
import { gzipSync, gunzipSync } from "node:zlib";
import { timingSafeEqual } from "node:crypto";

// A function import must never enable the passwordless development preview.
export const hosted =
  process.env.VERCEL === "1" || !process.argv[1]?.endsWith("/server.js");
const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const durable = Boolean(hosted && url && process.env.AGENCY_PASSWORD);
const pool = durable
  ? new Pool({
      connectionString: url,
      max: 2,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 10000,
      allowExitOnIdle: true,
    })
  : null;
pool?.on("error", () => console.error("PostgreSQL connection lost"));
let initialized;
async function prepare() {
  // Use a private schema, including on hosts that expose public tables over HTTP.
  if (!initialized)
    initialized = pool
      .query(
        `
    CREATE SCHEMA IF NOT EXISTS sdm_social;
    CREATE TABLE IF NOT EXISTS sdm_social.store (
      id text PRIMARY KEY,
      data bytea NOT NULL
    );
  `,
      )
      .catch((error) => {
        initialized = undefined;
        throw error;
      });
  return initialized;
}

let current;
export async function readImage(url) {
  const result = await current.query(
    "SELECT data FROM sdm_social.store WHERE id=$1",
    [url],
  );
  return result.rows[0]?.data;
}
export function storeImage(url, buf) {
  return current.query("INSERT INTO sdm_social.store(id,data) VALUES($1,$2)", [
    url,
    buf,
  ]);
}

function reject(res, status, message) {
  res.removeHeader("Set-Cookie");
  res.removeHeader("Location");
  res.removeHeader("Content-Length");
  res.removeHeader("ETag");
  res.statusCode = status;
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ message }));
}

export function workerAuthorized(req, secret = process.env.CRON_SECRET) {
  if (
    !secret ||
    req.method !== "GET" ||
    req.url.split("?")[0] !== "/api/agency/website-worker"
  )
    return false;
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(req.headers.authorization || "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function openWorkspace(conn, write) {
  await conn.query("BEGIN");
  if (write) {
    await conn.query("SET LOCAL lock_timeout='5s'");
    await conn.query("SELECT pg_advisory_xact_lock(902504671)");
  }
  const { rows } = await conn.query(
    "SELECT data FROM sdm_social.store WHERE id='workspace'",
  );
  return rows.length ? JSON.parse(gunzipSync(rows[0].data).toString()) : null;
}

async function writeWorkspace(conn, snapshot) {
  const data = gzipSync(JSON.stringify(snapshot), { level: 3 });
  await conn.query(
    "INSERT INTO sdm_social.store(id,data) VALUES('workspace',$1) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data",
    [data],
  );
}

// Apply only the completed job's changes to the latest snapshot. The network
// work runs outside both the Express instance and the DB transaction.
export async function updateWorkspace(merge) {
  const conn = await pool.connect();
  try {
    const snapshot = await openWorkspace(conn, true);
    if (!snapshot?.db) throw Error("Workspace unavailable");
    merge(snapshot.db);
    await writeWorkspace(conn, snapshot);
    await conn.query("COMMIT");
  } catch (error) {
    await conn.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// Record the outcome of provider work that ran after its claim was committed.
// It takes its turn behind other requests, restores the latest workspace and
// commits whatever happened, without holding the lock during the provider call.
export async function transact(app, work, patience = 45000) {
  const end = Date.now() + patience;
  for (;;) {
    const task = tail.then(() => record(app, work));
    tail = task.catch(() => {});
    try {
      return await task;
    } catch (error) {
      // Another server may hold the workspace for a while. The answer from
      // the provider is known, so wait for a turn instead of dropping it.
      if (error.code !== "55P03" || Date.now() > end) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}
async function record(app, work) {
  const conn = await pool.connect();
  try {
    app.locals.restore(await openWorkspace(conn, true));
    const result = work();
    await writeWorkspace(conn, app.locals.snapshot());
    await conn.query("COMMIT");
    return result;
  } catch (error) {
    await conn.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// The existing Express app owns a single mutable workspace. Serialize invocations
// within one warm instance and lock writes across instances in PostgreSQL.
let tail = Promise.resolve();
export function serve(req, res, app) {
  const task = tail.then(() => dispatch(req, res, app));
  tail = task.catch(() => {});
  // Website reads use only their own workspace IDs and credential snapshot.
  // Let other requests use the app and the DB while ZUOPS reads those sites.
  return task.then((afterCommit) => afterCommit?.());
}
async function dispatch(req, res, app) {
  const path = req.url.split("?")[0];
  req.websiteWorker = durable && workerAuthorized(req);
  const write =
    req.websiteWorker ||
    (req.method !== "GET" &&
      req.method !== "HEAD" &&
      !(
        req.method === "POST" &&
        /^\/api\/agency\/content-prep\/recheck\/?$/i.test(path)
      )) ||
    path.endsWith("/callback");
  const authenticated =
    req.headers.cookie?.includes("sdmsession=") ||
    req.headers["x-client"] ||
    req.headers["x-connection"];
  const needsDB =
    durable && (authenticated || req.websiteWorker || path === "/api/login");
  let conn;
  const end = res.end;
  try {
    if (needsDB) {
      await prepare();
      conn = await pool.connect();
      const snapshot = await openWorkspace(conn, write);
      app.locals.restore(snapshot);
      current = conn;
    }
    // Delay the response until its changes commit. No serverless route streams files.

    const chunks = await new Promise((resolve, reject) => {
      res.end = (...args) => {
        res.end = end;
        resolve(args);
        return res;
      };
      app(req, res, (err) => {
        if (err) reject(err);
        else {
          res.statusCode = 404;
          res.end();
        }
      });
    });
    if (conn) {
      if (write && res.statusCode < 400 && !req.workerIdle) {
        await writeWorkspace(conn, app.locals.snapshot());
      }
      // Failed requests may already have inserted attachment bytes. Do not
      // commit an orphan if the grant expired before the workspace update.
      await conn.query(res.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
    }
    if (res.statusCode === 200 && typeof req.afterCommit === "function")
      return req.afterCommit;
    res.end(...chunks);
  } catch (error) {
    res.end = end;
    if (conn) await conn.query("ROLLBACK").catch(() => {});
    console.error("SDM request failed", error.code || error.name);
    if (!res.headersSent)
      reject(
        res,
        503,
        error.code === "55P03"
          ? "Another update is in progress. Try again shortly."
          : "Unable to open the agency database. Check the Vercel database connection.",
      );
  } finally {
    current = undefined;
    conn?.release();
  }
}
