import {
  hosted,
  durable,
  storeImage,
  readImage,
  updateWorkspace,
  transact,
} from "./hosted.js";
import {
  startImport,
  importStatus,
  claimSites,
  readSite,
  completeSites,
  atLimit,
} from "./website-import.js";
import { initial } from "./initial.js";
import { moveDates } from "./client/calendar-moves.js";
import { validatedKit, validateGraphic } from "./client/creative.js";
import {
  batchReceipt,
  recordedGraphic,
  recordGraphic,
  attachGraphics,
} from "./client/graphic-batch.js";
import { captionMax, captionLengthIssue } from "./client/post-tools.js";
import {
  accessFor,
  pending,
  reviewDecision,
  reviewerView,
} from "./reviewer.js";
import { clientSummary, forAgencyOnly } from "./client/summary.js";
import { brandPatch, captionIssue, writingBrief } from "./client/brand.js";
import { monthlyConflict, readiness, reviewIssue } from "./client/planning.js";
import express from "express";
import {
  currentException,
  reviewSnapshot,
  reportDecision,
} from "./client/report-cycle.js";
import { syncImpact } from "./sync-impact.js";
import {
  prepReadiness,
  previewDrafts,
  recheckDrafts,
  prepReceipt,
  savePrepared,
} from "./content-prep.js";
import {
  accountHealth,
  commandCenter,
  healthRef,
  pendingImpact,
  postAbsences,
  workspaceLabels,
} from "./account-health.js";
import { heldCalendar, calendarPhoto } from "./calendar-agent.js";
import {
  audienceReadiness,
  pendingExpiry,
  restoreRoster,
} from "./audience-readiness.js";
import { clientBrief } from "./client/brief.js";
import {
  schedulingQueue,
  schedulingDetail,
  schedulingPreview,
  schedulingReceipt,
  saveScheduling,
  timingHandoff,
} from "./scheduling.js";
import { followQueue, followDetail, checkFollow } from "./follow-up.js";
import { executionQueue, preflight, executionHandoff } from "./execution.js";
import {
  approvalOverview,
  approvalDetail,
  approvalPreview,
  approvalReceipt,
  submitApproval,
} from "./approval-center.js";
import {
  providerNames,
  credentials,
  pendingSnapshot,
  restorePending,
  configureGrants,
  grantSnapshot,
  connectionMode,
  setGrant,
  disconnect,
  startSignIn,
  finishSignIn,
} from "./agency-auth.js";
import { rateLimit } from "express-rate-limit";
import fs from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  randomUUID,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import multer from "multer";
import sharp from "sharp";
import {
  directory,
  profileLabel,
  accountListings,
  providerArchive,
  fromRemote,
  applyOverview,
  missingBrandFields,
  applyGoogleProfiles,
  checkProvider,
  activeInvites,
  invitationOpen,
  zernio,
  deliver,
  prepareDelivery,
  recheckDelivery,
  listAll,
  zuops,
  sendPost,
  unscheduleForImage,
  requireOk as check,
} from "./providers.js";
import {
  held,
  profileOwners,
  matchReview,
  refreshMatches,
  stageMatches,
} from "./profile-matches.js";
import { sampleDemo, socials } from "./demo.js";
import { photoInfo, inspectClip } from "./post-media.js";
import {
  saveAdditions,
  networkPeers,
  afterDeletion,
} from "./client/network-additions.js";
import { savedEditions, canEdit } from "./client/editions.js";
import {
  claim,
  guardClaims,
  guardTwins,
  waitFor,
  settle,
  settleFromSync,
} from "./delivery.js";
import { agencyBranding } from "./branding.js";
import { newClient, addClient, foundAccounts } from "./client-setup.js";
import { scheduledImages } from "./client/image-actions.js";
import {
  editionIssue,
  checkNetwork,
  localAsset,
  movie,
  publishIssue,
  networkNames,
} from "./client/network-rules.js";
if (!hosted && fs.existsSync(".env")) process.loadEnvFile();
const args = process.argv.slice(2);
const portArg = args.findIndex((arg) => arg === "--port" || arg === "-p");
const requestedPort =
  portArg >= 0
    ? args[portArg + 1]
    : args.find((arg) => arg.startsWith("--port="))?.slice(7);
const port = Number(requestedPort || process.env.PORT || 5173);
if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw new Error("Invalid server port.");
const app = express();
const read = (name, def) =>
  fs.existsSync("private/" + name + ".json")
    ? JSON.parse(fs.readFileSync("private/" + name + ".json"))
    : def;
if (!hosted) fs.mkdirSync("private/media", { recursive: true, mode: 0o700 });
const seed = read("import", {
  profiles: [],
  workspaces: [],
  accounts: [],
  posts: [],
});
const brands = read("brands", []);
const statePath = "private/state.json.gz";
const imported = hosted ? initial(seed, brands, read) : null;
let db = hosted
  ? imported
  : fs.existsSync(statePath)
    ? JSON.parse(gunzipSync(fs.readFileSync(statePath)).toString("utf8"))
    : read("state", null) || initial(seed, brands, read);
restoreRoster(db);
const save = (snapshot = db) => {
  if (hosted) return;
  fs.writeFileSync(
    "private/state.tmp",
    gzipSync(JSON.stringify(snapshot), { level: 3 }),
    { mode: 0o600 },
  );
  fs.renameSync("private/state.tmp", statePath);
};
// A failed local disk write must not leak uncommitted uploads or attachments
// into subsequent reads. Hosted persistence is committed by the request wrapper.
function commitClient(c, next) {
  if (!hosted)
    save({ ...db, clients: db.clients.map((row) => (row === c ? next : row)) });
  Object.assign(c, next);
}
const secret = () => randomBytes(32).toString("hex");
const sessions = new Map();
const production = hosted || process.env.NODE_ENV === "production";
const password = process.env.AGENCY_PASSWORD;
let lock = hosted ? null : read("access", null);
let preview = !production && !password && !lock;
let keyring;
let storedKeys = {};
function persistCredentials(nextKeys = storedKeys, oauth = grantSnapshot()) {
  const keys = { ...nextKeys, oauth };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyring, iv);
  const staged = { ...lock };
  staged.keys = Buffer.concat([
    cipher.update(JSON.stringify(keys)),
    cipher.final(),
  ]).toString("hex");
  staged.tag = cipher.getAuthTag().toString("hex");
  staged.iv = iv.toString("hex");
  saveLock(staged);
  lock = staged;
}
function unlock(pass, reuse = false) {
  if (typeof pass !== "string" || !pass || pass.length > 512) return false;
  if (password && password !== pass) return false;
  if (!password && !lock) return false;
  const salt = lock?.salt || secret();
  if (!reuse) {
    const bytes = scryptSync(pass, salt, 64);
    const hash = bytes.subarray(0, 32).toString("hex");
    if (
      lock &&
      !password &&
      !timingSafeEqual(Buffer.from(hash), Buffer.from(lock.hash))
    )
      return false;
    if (!lock || lock.hash !== hash) lock = { salt, hash };
    keyring = bytes.subarray(32);
  }
  if (lock.keys) {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyring,
      Buffer.from(lock.iv, "hex"),
    );
    decipher.setAuthTag(Buffer.from(lock.tag, "hex"));
    const keys = JSON.parse(
      Buffer.concat([
        decipher.update(Buffer.from(lock.keys, "hex")),
        decipher.final(),
      ]).toString(),
    );
    for (const k of ["ZERNIO_API_KEY", "ZUOPS_API_KEY"]) {
      if (keys[k]) storedKeys[k] = keys[k];
      if (keys[k] && !process.env[k]) process.env[k] = keys[k];
    }
    configureGrants(keys.oauth, persistCredentials);
  } else if (!lock.keys) configureGrants({}, persistCredentials);
  return true;
}
if (password) unlock(password);
const serverKeys = {
  ZERNIO_API_KEY: process.env.ZERNIO_API_KEY,
  ZUOPS_API_KEY: process.env.ZUOPS_API_KEY,
};
app.locals.restore = (snapshot) => {
  db = restoreRoster(snapshot?.db || structuredClone(imported));
  const sameLock =
    lock &&
    lock.salt === snapshot?.lock?.salt &&
    lock.hash === snapshot.lock.hash &&
    keyring;
  lock = snapshot?.lock || null;
  for (const [key, v] of Object.entries(serverKeys)) {
    if (v) process.env[key] = v;
    else delete process.env[key];
  }
  storedKeys = {};
  if (sameLock) {
    unlock(password, true);
  } else unlock(password);
  sessions.clear();
  restorePending();
  if (lock?.runtime) {
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        keyring,
        Buffer.from(lock.runtime.iv, "hex"),
      );
      decipher.setAuthTag(Buffer.from(lock.runtime.tag, "hex"));
      const runtime = JSON.parse(
        Buffer.concat([
          decipher.update(Buffer.from(lock.runtime.data, "base64")),
          decipher.final(),
        ]).toString(),
      );
      for (const [id, expiry] of runtime.sessions)
        if (expiry > Date.now()) sessions.set(id, expiry);
      restorePending(runtime.pending);
    } catch {
      throw Error("Session storage unavailable");
    }
  }
};
app.locals.snapshot = () => {
  if (!lock || !keyring) throw Error("Agency lock unavailable");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyring, iv);
  const data = Buffer.concat([
    cipher.update(
      JSON.stringify({ sessions: [...sessions], pending: pendingSnapshot() }),
    ),
    cipher.final(),
  ]);
  lock.runtime = {
    iv: iv.toString("hex"),
    tag: cipher.getAuthTag().toString("hex"),
    data: data.toString("base64"),
  };
  return { db, lock };
};
function saveLock(snapshot = lock) {
  if (hosted) return;
  fs.writeFileSync("private/access.tmp", JSON.stringify(snapshot), {
    mode: 0o600,
  });
  fs.renameSync("private/access.tmp", "private/access.json");
}
if (
  !hosted &&
  !password &&
  (process.env.ZERNIO_API_KEY || process.env.ZUOPS_API_KEY)
)
  throw Error("Set AGENCY_PASSWORD before enabling API keys.");
const connected = () =>
  Object.fromEntries(
    providerNames.map((name) => [
      name,
      ["key", "oauth"].includes(connectionMode(name)),
    ]),
  );
app.disable("x-powered-by");
// Vercel sets the visitor's address itself. Without this, sign-in limits
// count every visitor as one. A local server has no proxy to trust.
if (hosted) app.set("trust proxy", 1);
// Development without a password opens the agency workspace. Keep it on this
// computer, and refuse other host names that resolve here (DNS rebinding),
// unless the operator explicitly passes --lan.
const lan = args.includes("--lan");
app.use((req, res, next) => {
  if (
    preview &&
    !lan &&
    !["localhost", "127.0.0.1", "[::1]"].includes(req.hostname)
  )
    return res
      .status(403)
      .type("text")
      .send("Open this preview at http://localhost, or restart with --lan.");
  next();
});
app.use((req, res, next) => {
  res.set("Referrer-Policy", "no-referrer");
  if (production)
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' blob: https:; media-src 'self' blob: https:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    );
  res.set("X-Content-Type-Options", "nosniff");
  if (req.method === "POST" && req.get("x-sdm") !== "1")
    return res.sendStatus(403);
  next();
});
app.use(express.json({ limit: "3mb" }));
const readOnly = hosted && !durable;
function signature(value) {
  return createHmac("sha256", password)
    .update("SDM read only " + value)
    .digest("hex");
}
function validSession(session) {
  if (!readOnly) return sessions.get(session) > Date.now();
  if (
    !password ||
    !session ||
    session.length !== 140 ||
    parseInt(session.slice(0, 12), 16) < Date.now()
  )
    return false;
  return timingSafeEqual(
    Buffer.from(session.slice(76)),
    Buffer.from(signature(session.slice(0, 76))),
  );
}
function signIn(req, res) {
  const expires = Date.now() + 43200000;
  let session = secret();
  if (readOnly) {
    session = expires.toString(16).padStart(12, "0") + session;
    session += signature(session);
  } else sessions.set(session, expires);
  res
    .cookie("sdmsession", session, {
      sameSite: "lax",
      httpOnly: true,
      secure: production,
      maxAge: 43200000,
    })
    .json({ ok: true });
}
app.post("/api/login", rateLimit({ windowMs: 60000, limit: 8 }), (req, res) => {
  check(unlock(req.body.password), "Check your agency password.", 401);
  signIn(req, res);
});
app.post("/api/secure", (req, res) => {
  check(preview && !req.get("x-client"), "Agency setup unavailable.", 403);
  const pass = req.body.password;
  check(
    typeof pass === "string" && pass.length >= 12 && pass.length <= 512,
    "Use at least 12 characters.",
  );
  const salt = secret();
  lock = {
    salt,
    hash: scryptSync(pass, salt, 64).subarray(0, 32).toString("hex"),
  };
  saveLock();
  preview = false;
  unlock(pass);
  signIn(req, res);
});
app.use(["/api", "/media"], (req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  const token = req.get("x-client");
  const session = req
    .get("cookie")
    ?.match(/(?:^|;\s*)sdmsession=([a-f0-9]+)(?:;|$)/)?.[1];
  // Scoped requests never inherit the operator's session in the same browser.
  req.agency =
    !("x-client" in req.headers) &&
    !("x-connection" in req.headers) &&
    (preview || validSession(session));
  if (hosted && req.method === "POST" && req.path !== "/logout") {
    check(
      !["/change/sunny-side", "/media/sunny-side"].includes(req.path),
      "Demo changes stay in the browser.",
      403,
    );
    check(
      !readOnly,
      "Set AGENCY_PASSWORD and DATABASE_URL in Vercel to enable saving.",
      503,
    );
    check(req.agency || token, "Sign in to change agency content.", 403);
  }
  const now = Date.now();
  req.scope = token
    ? db.clients.find((c) => !held(c) && accessFor(c, token, now))
    : null;
  req.reviewer = !!req.scope && accessFor(req.scope, token, now) === "reviewer";
  if (req.reviewer) {
    const read = ["GET", "HEAD"].includes(req.method);
    check(
      read
        ? req.baseUrl === "/media" ||
            req.path === "/clients" ||
            /^\/client\/[^/]+$/.test(req.path)
        : req.method === "POST" &&
            req.baseUrl === "/api" &&
            /^\/change\/[^/]+$/.test(req.path),
      "Review-only access.",
      403,
    );
  }
  check(
    !token || req.scope,
    "This client link has expired or was revoked.",
    403,
  );
  req.allowed = (c) => req.agency || req.scope === c || (!token && c.demo);
  req.find = (id) => {
    let c = db.clients.find((c) => c.id === id);
    check(c && req.allowed(c), "Access denied.", 403);
    if (c.demo && (hosted || !req.agency)) {
      check(
        ["GET", "HEAD"].includes(req.method),
        "Practice changes stay in this tab.",
        403,
      );
      return sampleDemo();
    }
    return c;
  };
  req.session = session;
  next();
});
function agencyOnly(req, res, next) {
  check(req.agency && !preview && keyring, "Sign in as the agency first.", 403);
  next();
}
// Serialize credential changes against the local server's sync just as
// hosted writes are serialized. A preview must not switch accounts mid-read.
const connectionUpdate = (action) => async (req, res) => {
  check(!busy.size, "Finish the current connection update first.", 409);
  busy.add(connectionUpdate);
  try {
    await action(req, res);
  } finally {
    busy.delete(connectionUpdate);
  }
};
app.post(
  "/api/keys",
  agencyOnly,
  connectionUpdate(async (req, res) => {
    const updates = [];
    for (const name of providerNames) {
      const key = name.toUpperCase() + "_API_KEY";
      const value = String(req.body[key] || "").trim();
      if (!value) continue;
      check(
        value.length >= 10 && value.length <= 4096 && !/\s/.test(value),
        "Check the key format.",
      );
      await checkProvider(name, { token: value, oauth: false });
      updates.push({ name, key, value });
    }
    check(updates.length, "Enter at least one key.");
    // Persist one complete key set before switching connections in memory.
    const nextKeys = { ...storedKeys };
    const grants = { ...grantSnapshot() };
    for (const { name, key, value } of updates) {
      nextKeys[key] = value;
      delete grants[name];
    }
    persistCredentials(nextKeys, grants);
    storedKeys = nextKeys;
    configureGrants(grants, persistCredentials);
    for (const { key, value } of updates) process.env[key] = value;
    res.json({ ok: true });
  }),
);
app.post("/api/auth/:name/start", agencyOnly, async (req, res) => {
  const { name } = req.params;
  check(providerNames.includes(name), "Unknown provider.");
  const origin = process.env.APP_ORIGIN || req.get("origin");
  check(
    origin &&
      origin === req.get("origin") &&
      (process.env.APP_ORIGIN || new URL(origin).host === req.get("host")),
    "Open the app at its own address to connect.",
  );
  try {
    const url = await startSignIn(name, req.session, origin);
    res.json({ url });
  } catch {
    check(
      false,
      "Couldn’t start sign-in. Try again on the hosted app or use an API key.",
      502,
    );
  }
});
app.get(
  "/api/auth/:name/callback",
  connectionUpdate(async (req, res) => {
    const { name } = req.params;
    let outcome = "failed";
    if (
      req.agency &&
      !preview &&
      !readOnly &&
      keyring &&
      providerNames.includes(name)
    ) {
      const params = new URL(req.originalUrl, "https://localhost").searchParams;
      try {
        const grant = await finishSignIn(name, req.session, params);
        await checkProvider(name, { token: grant.access_token, oauth: true });
        setGrant(name, grant);
        outcome = "connected";
      } catch (error) {
        if (error.error === "access_denied") outcome = "cancelled";
      }
    }
    res.redirect(303, "/settings?auth=" + outcome);
  }),
);
app.post(
  "/api/auth/:name/disconnect",
  agencyOnly,
  connectionUpdate(async (req, res) => {
    const { name } = req.params;
    check(
      providerNames.includes(name) && grantSnapshot()[name],
      "No active sign-in.",
    );
    await disconnect(name);
    res.json({ ok: true });
  }),
);
app.post("/api/logout", (req, res) => {
  sessions.delete(req.session);
  res.clearCookie("sdmsession").json({ ok: true });
});
// Before sign-in, share only the agency name shown on the entry page.
function brandingFor(req) {
  const { name, operator, homeClient, connectPortal } = agencyBranding();
  return req.agency ? { name, operator, homeClient, connectPortal } : { name };
}
app.get("/api/clients", (req, res) =>
  res.json(
    req.reviewer
      ? {
          reviewer: true,
          clients: [{ id: req.scope.id, name: req.scope.name }],
        }
      : {
          agency: !!req.agency,
          branding: brandingFor(req),
          preview,
          login: !!(password || lock),
          hosted,
          readOnly,
          connected: connected(),
          modes: req.agency
            ? Object.fromEntries(
                providerNames.map((name) => [name, connectionMode(name)]),
              )
            : undefined,
          syncedAt: db.syncedAt,
          clients: db.clients
            .filter(req.allowed)
            .map(
              ({
                name,
                id,
                demo,
                workspace,
                profiles,
                accounts,
                agencyOnly,
              }) => ({
                ...(req.agency && !preview && !readOnly && !demo && !agencyOnly
                  ? { healthRef: healthRef(id) }
                  : {}),
                name,
                id,
                demo,
                workspace: !!workspace,
                zernio: !!profiles.length,
                ...(req.agency ? { connected: accounts.length > 0 } : {}),
              }),
            ),
        },
  ),
);
app.get("/api/agency/profile-matches/:id", agencyOnly, (req, res) => {
  check(!readOnly, "Profile matching requires a writable workspace.", 403);
  res.json(matchReview(db, req.params.id));
});
app.post("/api/agency/profile-matches/:id", agencyOnly, (req, res) => {
  check(!readOnly, "Profile matching requires a writable workspace.", 403);
  check(!busy.size, "Wait for the current update to finish.", 409);
  const next = stageMatches(db, req.params.id, req.body);
  save(next);
  db = next;
  res.json(matchReview(db, req.params.id));
});
app.get("/api/agency/brief/:id/:days", (req, res) => {
  check(req.agency && !preview, "Agency sign-in required.", 403);
  res.json(clientBrief(db, req.params.id, req.params.days));
});
const reportOptions = {
  readOnly,
  digest: (value) => createHash("sha256").update(value).digest("hex"),
};
const prepPath = "/api/agency/content-prep";
function prepAccess(req) {
  check(!readOnly, "A writable agency workspace is required.", 403);
  return { session: req.session, key: keyring };
}
function prepTarget(req) {
  check(
    ["4", "8", "12"].includes(req.query.target),
    "Select a monthly target.",
    400,
  );
  return Number(req.query.target);
}
app.get(prepPath, agencyOnly, (req, res) => {
  prepAccess(req);
  res.json(prepReadiness(db, prepTarget(req)));
});
app.get(prepPath + "/preview", agencyOnly, (req, res) => {
  const auth = prepAccess(req);
  const refs =
    typeof req.query.refs === "string" ? req.query.refs.split(",") : [];
  res.json(
    previewDrafts(
      db,
      prepTarget(req),
      refs,
      auth,
      new Date(),
      req.query.edit === "1",
    ),
  );
});
app.get(prepPath + "/receipt/:operation", agencyOnly, (req, res) => {
  res.json(prepReceipt(db, req.params.operation, prepAccess(req)));
});
app.post(prepPath + "/recheck", agencyOnly, (req, res) => {
  const auth = prepAccess(req);
  res.json(recheckDrafts(db, req.body, auth));
});
app.post(prepPath, agencyOnly, (req, res) => {
  const auth = prepAccess(req);
  check(!busy.size, "Wait for the current update to finish.", 409);
  const { next, result } = savePrepared(db, req.body, auth, validatePost);
  save(next);
  db = next;
  res.json(result);
});

const followPath = "/api/agency/follow-up";
function followAccess(req) {
  return { ...prepAccess(req), configured: !!connected().zernio };
}
app.get(followPath, agencyOnly, (req, res) =>
  res.json(followQueue(db, followAccess(req))),
);
app.get(followPath + "/:ref/:kind", agencyOnly, (req, res) => {
  res.json(
    followDetail(db, followAccess(req), {
      ...req.params,
      revision: req.query.revision,
    }),
  );
});
app.post(followPath, agencyOnly, (req, res) => {
  const auth = followAccess(req);
  check(!busy.size, "Wait for the current update to finish.", 409);
  const { next, result } = checkFollow(db, auth, req.body);
  save(next);
  db = next;
  res.json(result);
});

const executionPath = "/api/agency/execution";
app.get(executionPath, agencyOnly, (req, res) =>
  res.json(executionQueue(db, followAccess(req))),
);
app.get(executionPath + "/:ref/preflight", agencyOnly, (req, res) => {
  const auth = followAccess(req);
  res.json(
    preflight(db, auth, req.params.ref, req.query.context, req.query.item),
  );
});

const timingPath = "/api/agency/scheduling";
app.get(timingPath, agencyOnly, (req, res) =>
  res.json(schedulingQueue(db, followAccess(req))),
);
app.get(timingPath + "/receipt/:operation", agencyOnly, (req, res) =>
  res.json(schedulingReceipt(db, followAccess(req), req.params.operation)),
);
app.get(timingPath + "/:ref", agencyOnly, (req, res) =>
  res.json(
    schedulingDetail(db, followAccess(req), req.params.ref, req.query.context),
  ),
);
app.get(timingPath + "/:ref/preview", agencyOnly, (req, res) => {
  const auth = followAccess(req);
  const { context, slots } = req.query;
  check(
    typeof slots === "string" && slots.length <= 1024,
    "Check planned times.",
  );
  const rows = slots.split(",").map((value) => {
    const parts = value.split("@");
    check(parts.length === 2, "Check planned times.");
    return { key: parts[0], when: parts[1] };
  });
  res.json(
    schedulingPreview(db, auth, { ref: req.params.ref, context, slots: rows }),
  );
});
app.post(timingPath, agencyOnly, (req, res) => {
  const auth = followAccess(req);
  check(!busy.size, "Wait for the current update to finish.", 409);
  const { next, result } = saveScheduling(db, auth, req.body);
  save(next);
  db = next;
  res.json(result);
});

const approvalPath = "/api/agency/approval-center";
app.get(approvalPath, agencyOnly, (req, res) => {
  res.json(approvalOverview(db, prepAccess(req)));
});
app.get(approvalPath + "/receipt/:operation", agencyOnly, (req, res) => {
  res.json(approvalReceipt(db, prepAccess(req), req.params.operation));
});
app.get(approvalPath + "/:ref", agencyOnly, (req, res) => {
  res.json(
    approvalDetail(db, req.params.ref, req.query.context, prepAccess(req)),
  );
});
app.get(approvalPath + "/:ref/preview", agencyOnly, (req, res) => {
  const auth = prepAccess(req);
  const { context, posts, fill = "" } = req.query;
  check(
    typeof posts === "string" && typeof fill === "string",
    "Choose drafts and destinations.",
  );
  res.json(
    approvalPreview(db, auth, {
      ref: req.params.ref,
      context,
      posts: posts.split(","),
      fill: fill ? fill.split(",") : [],
    }),
  );
});
app.post(approvalPath, agencyOnly, async (req, res) => {
  const auth = prepAccess(req);
  check(!busy.size, "Wait for the current update to finish.", 409);
  busy.add("*");
  try {
    // Resolve the exact signed selection before inspecting local files. Verify
    // the proposal and its expiry again after asynchronous reads, before save.
    const selected = [];
    let owner;
    submitApproval(db, auth, req.body, (c, row, post) => {
      owner = c;
      selected.push(post);
      return validatePost(c, row, post);
    });
    await withInfo(owner, selected, true);
    requireCurrent(req, owner);
    const { next, result } = submitApproval(db, auth, req.body, validatePost);
    save(next);
    db = next;
    res.json(result);
  } finally {
    busy.delete("*");
  }
});

app.get("/api/agency/command-center", agencyOnly, (req, res) => {
  check(!readOnly, "A writable agency workspace is required.", 403);
  res.json({ ...commandCenter(db), zernio: !!connected().zernio });
});
app.get("/api/agency/account-health", agencyOnly, (req, res) => {
  check(!readOnly, "A writable agency workspace is required.", 403);
  res.json({ ...accountHealth(db), zernio: !!connected().zernio });
});
app.get("/api/agency/audience-readiness", agencyOnly, (req, res) => {
  check(!readOnly, "A writable agency workspace is required.", 403);
  res.json(audienceReadiness(db));
});
app.get("/api/agency/analytics/:month", (req, res) => {
  check(req.agency && !preview, "Agency sign-in required.", 403);
  res.json(
    reviewSnapshot(db, req.params.month, req.query.client, reportOptions),
  );
});
app.get("/api/agency/report-exceptions/:month/:id", agencyOnly, (req, res) => {
  check(!readOnly, "A writable agency workspace is required.", 403);
  const { month, id } = req.params;
  const target = currentException(
    db,
    month,
    id,
    req.query.check,
    reportOptions,
  );
  // Ownership review uses its own restricted projection, never the workspace.
  if (target.action === "dates") target.client = view(req, req.find(id));
  res.json(target);
});
app.post("/api/agency/reports/:month/:id", agencyOnly, (req, res) => {
  check(!readOnly, "Report approval requires a writable workspace.", 403);
  check(!busy.size, "Wait for the current update to finish.", 409);
  const result = reportDecision(
    db,
    req.params.month,
    req.params.id,
    req.body,
    reportOptions,
  );
  if (!result.next) return res.json(result);
  save(result.next);
  db = result.next;
  res.json(result.snapshot);
});
app.get("/api/agency/clients", (req, res) => {
  check(req.agency, "Agency access required.", 403);
  res.json(clientSummary(db.clients));
});
// Zernio creates the client; nothing is saved here until it confirms.
app.post("/api/agency/clients", agencyOnly, async (req, res) => {
  check(!readOnly, "Adding clients requires a writable workspace.", 403);
  check(!busy.size, "Finish the current update first.", 409);
  check(connected().zernio, "Connect Zernio in Settings first.", 409);
  const input = newClient(db.clients, req.body);
  busy.add("*");
  try {
    const { data } = await zernio("profiles", "POST", {
      name: input.name,
      timezone: input.zone,
    });
    const next = addClient(db, input, data);
    save(next.db);
    db = next.db;
    res.status(201).json({ id: next.client.id });
  } finally {
    busy.delete("*");
  }
});
function view(req, c) {
  // The agency calendar needs neither the full edit history nor assets.
  // Keep the established authenticated archive view for non-calendar callers.
  if (held(c) && (preview || !req.agency || req.get("x-sdm-calendar") === "1"))
    return heldCalendar(db, c, req.agency && !preview);
  if (req.reviewer) return reviewerView(c);
  const {
    link,
    reviewerLink,
    connectLink,
    connectUrl,
    invites,
    creativeKit,
    graphicReceipts,
    reportingHold,
    matchMissing,
    ideas,
    ...fields
  } = c;
  return {
    ...fields,
    ...(req.agency && !preview && !held(c) && !c.demo && db.postsSyncedAt
      ? { postImport: db.postsSyncedAt }
      : {}),
    ...((hosted || !req.agency) && c.demo ? { localDemo: true } : {}),
    ...(req.agency || c.demo
      ? { creativeKit, batchOutputs: graphicReceipts?.map((r) => r.url) }
      : {}),
    ...(held(c) ? { accounts: [], profiles: [] } : {}),
    ...(req.agency && !held(c)
      ? { link, reviewerLink, connectLink, connectUrl, invites }
      : {}),
    ideas: ideas || [],
    posts: c.posts.flatMap(({ dispatch, sends, ...p }) => {
      const agencyOnly = forAgencyOnly(c, p);
      // Say that the post is being sent, never under which reference.
      if (dispatch)
        p.sending = { at: dispatch.at, found: dispatch.found === true };
      // A malformed saved time must not break the calendar for everyone.
      if (typeof p.when !== "string") p.when = "";
      return agencyOnly && !req.agency
        ? []
        : [{ ...p, agencyOnly, accounts: p.accounts || [] }];
    }),
  };
}
app.get("/api/connections", (req, res) => {
  const bearer = req.get("x-connection");
  const c =
    bearer &&
    db.clients.find(
      (c) =>
        !c.agencyOnly &&
        !held(c) &&
        c.connectLink?.token === bearer &&
        c.connectLink.expires > Date.now(),
    );
  check(
    c,
    "This link is no longer active. Ask the agency for a new connection link.",
    403,
  );
  res.json({
    name: c.name,
    agency: agencyBranding().name,
    connectUrl: c.connectUrl,
    accounts: c.accounts.map(({ displayName, platform, status }) => ({
      displayName,
      platform,
      status,
    })),
    invites: (c.invites || [])
      .filter((i) => !i.expiresAt || Date.parse(i.expiresAt) > Date.now())
      .map(({ platform, url }) => ({ platform, url })),
  });
});
app.get("/api/client/:id", (req, res) => {
  // A brief action must validate the evidence and destination against the
  // same saved state. The summary endpoint never returns workspace data.
  const id = req.params.id;
  if (Object.hasOwn(req.query, "execution")) {
    check(req.agency && !preview && keyring, "Agency access required.", 403);
    const auth = followAccess(req),
      c = req.find(id);
    const selection = executionHandoff(db, auth, healthRef(id), req.query);
    return res.json({ selection, client: view(req, c) });
  }
  if (Object.hasOwn(req.query, "timing")) {
    check(req.agency && !preview && keyring, "Agency access required.", 403);
    const auth = followAccess(req),
      c = req.find(id);
    const selection = timingHandoff(
      db,
      auth,
      healthRef(id),
      req.query.timing,
      req.query.item,
    );
    return res.json({ selection, client: view(req, c) });
  }
  if (Object.hasOwn(req.query, "follow")) {
    check(req.agency && !preview && keyring, "Agency access required.", 403);
    const auth = followAccess(req);
    const c = req.find(id);
    const { ref, task } = followDetail(db, auth, {
      ref: healthRef(id),
      kind: req.query.kind,
      revision: req.query.follow,
    });
    return res.json({ ref, task, client: view(req, c) });
  }
  if (Object.hasOwn(req.query, "approval")) {
    check(req.agency && !preview && keyring, "Agency access required.", 403);
    const c = req.find(id);
    const { row } = approvalDetail(
      db,
      healthRef(id),
      req.query.approval,
      prepAccess(req),
    );
    return res.json({ row, client: view(req, c) });
  }
  if (Object.hasOwn(req.query, "command")) {
    check(
      req.agency && !preview && !readOnly && keyring,
      "Agency access required.",
      403,
    );
    const c = req.find(id);
    const {
      rows: [row],
    } = commandCenter(db, new Date(), c);
    check(
      row && req.query.command === row.id,
      "This queue changed. Refresh the dashboard.",
      409,
    );
    // A held queue selection never needs the general archive projection.
    return res.json({
      row,
      client: held(c) ? heldCalendar(db, c, true) : view(req, c),
    });
  }
  if (Object.hasOwn(req.query, "briefDays")) {
    check(req.agency && !preview, "Agency sign-in required.", 403);
    const brief = clientBrief(db, id, req.query.briefDays);
    return res.json(
      brief.blocked ? { brief } : { brief, client: view(req, req.find(id)) },
    );
  }
  res.json(view(req, req.find(id)));
});
// Read only canonical assets already owned by this client. Never resolve a
// supplied remote URL. Older JPEGs have no dimensions until first use.
function requireCurrent(req, c) {
  const scope = req.reviewer ? "reviewer" : "editor";
  check(
    db.clients.includes(c) &&
      !held(c) &&
      !c.agencyOnly &&
      (req.agency
        ? preview || validSession(req.session)
        : req.scope === c && accessFor(c, req.get("x-client")) === scope),
    "Access expired. Open the client again.",
    403,
  );
}
async function ownedInfo(c, src, verify = false) {
  check(
    typeof src === "string" &&
      localAsset(src) &&
      c.library?.filter((s) => s === src).length === 1 &&
      db.clients.filter((owner) => owner.library?.includes(src)).length === 1,
    "Choose an upload belonging only to this client.",
    400,
  );
  const saved = c.assetInfo?.[src];
  if (saved && !verify) return saved;
  check(saved || !movie(src), "Upload this video again.");
  try {
    const bytes = hosted
      ? await readImage(src)
      : await fs.promises.readFile("private" + src);
    if (saved) {
      check(
        bytes.length === saved.bytes &&
          createHash("sha256").update(bytes).digest("hex") ===
            (saved.fileDigest || saved.digest),
        "Media changed.",
        409,
      );
      return saved;
    }
    return await photoInfo(bytes);
  } catch {
    check(false, "Attachment unavailable or changed. Upload it again.", 409);
  }
}
async function withInfo(c, rows, verify = false) {
  const info = { ...c.assetInfo };
  const sources = new Set(
    rows.flatMap((r) => {
      const old = r?.id && c.posts.find((p) => p.id === r.id);
      // Locked siblings are compared verbatim below; never import their remote attachments.
      if (old?.edition && !canEdit(old)) return [];
      return Array.isArray(r?.media) ? r.media : [];
    }),
  );
  check(sources.size <= 120, "Too many attachments.");
  for (const src of sources) {
    if (c.demo && /^\/bakery\/\d+\.webp$/.test(src)) continue;
    info[src] = await ownedInfo(c, src, verify);
  }
  return { ...c, assetInfo: info };
}
// Validate both the uploaded output and the originals used for fitting.
async function editionMedia(c, input, extend = false) {
  const fits = input.fitSources ?? [];
  check(
    Array.isArray(fits) &&
      fits.length <= 110 &&
      fits.every(
        (entry) =>
          Array.isArray(entry) &&
          entry.length === 2 &&
          typeof entry[0] === "string" &&
          localAsset(entry[0]) &&
          !movie(entry[0]),
      ),
    "Check the original images.",
  );
  const source = c.posts.find((r) => r.id === input.source?.id);
  const originals =
    extend && source
      ? networkPeers(c, source).flatMap((r) =>
          (r.media || []).filter(localAsset),
        )
      : [];
  const next = await withInfo(
    c,
    [...input.rows, { media: [...originals, ...fits.map(([src]) => src)] }],
    true,
  );
  for (const [src, digest] of fits)
    check(
      next.assetInfo[src]?.digest === digest,
      "A source photo changed. Reopen the post.",
      409,
    );
  return next;
}
app.get("/api/media/:id/info/:file", async (req, res) => {
  const c = req.find(req.params.id);
  check(!c.agencyOnly && !held(c) && !req.reviewer, "Access denied.", 403);
  const info = await ownedInfo(c, "/media/" + req.params.file);
  requireCurrent(req, c);
  res.json(info);
});
const upload = multer({ limits: { fileSize: 12 * 1024 * 1024 } });
app.post(
  "/api/media/:id",
  rateLimit({ windowMs: 60000, limit: 120 }),
  upload.single("image"),
  async (req, res) => {
    const c = req.find(req.params.id);
    check(
      !busy.has("*") && !busy.has(c.id),
      "Another update is in progress. Try again in a moment.",
      409,
    );
    check(!c.agencyOnly, "Archives are read-only.", 403);
    check(!held(c), "Resolve the profile match before uploading media.", 409);
    requireCurrent(req, c);
    check(req.file, "Choose a photo or video.");
    let receipt, key;
    if (req.body.graphic !== undefined) {
      check(req.agency, "Agency login required.", 403);
      let graphic;
      try {
        graphic = JSON.parse(req.body.graphic);
      } catch {
        check(false, "Check the graphic details.");
      }
      if (graphic?.batch !== undefined) {
        receipt = batchReceipt(c, graphic);
        // Deduplicate only exact replays for this client and draft revision.
        key = createHash("sha256")
          .update(JSON.stringify(receipt))
          .update(req.file.buffer)
          .digest("hex");
        const existing = recordedGraphic(c, key);
        if (existing) return res.json({ url: existing });
      } else validateGraphic(c, graphic);
    }
    busy.add(c.id);
    try {
      const clip = req.file.mimetype === "video/mp4";
      if (clip)
        check(
          req.agency && !preview && req.body.graphic === undefined,
          "Agency login required for video uploads.",
          403,
        );
      const url = "/media/" + randomUUID() + (clip ? ".mp4" : ".jpg");
      const bytes = clip
        ? req.file.buffer
        : await sharp(req.file.buffer, { limitInputPixels: 40000000 })
            .rotate()
            .resize({
              width: 2400,
              height: 2400,
              fit: "inside",
              withoutEnlargement: true,
            })
            .flatten({ background: "#fff" })
            .jpeg({ quality: 90 })
            .toBuffer()
            .catch(() =>
              check(false, "Use a JPG, PNG or WebP photo up to 12 MB."),
            );
      const info = clip ? await inspectClip(bytes) : await photoInfo(bytes);
      requireCurrent(req, c);
      if (hosted) await storeImage(url, bytes);
      else fs.writeFileSync("private" + url, bytes, { mode: 0o600 });
      const next = {
        ...c,
        assetInfo: { ...c.assetInfo, [url]: info },
        library: [url, ...(c.library || [])],
      };
      recordGraphic(next, receipt, key, url);
      try {
        requireCurrent(req, c);
        commitClient(c, next);
      } catch (error) {
        if (!hosted) fs.rmSync("private" + url, { force: true });
        throw error;
      }
      res.json({ url, info });
    } finally {
      busy.delete(c.id);
    }
  },
);
// Both routes authorize the current record before reaching storage. Never
// echo storage paths from sendFile (even for an opaque selector).
async function serveImage(src, res, next) {
  if (hosted) {
    const bytes = await readImage(src);
    check(bytes, "Image not found", 404);
    if (movie(src)) {
      res.type("video/mp4").set("Accept-Ranges", "bytes");
      const range = res.req.range(bytes.length);
      if (range === -1)
        return res
          .status(416)
          .set("Content-Range", "bytes */" + bytes.length)
          .end();
      if (range?.type === "bytes" && range.length === 1) {
        const { start, end } = range[0];
        return res
          .status(206)
          .set(
            "Content-Range",
            "bytes " + start + "-" + end + "/" + bytes.length,
          )
          .send(bytes.subarray(start, end + 1));
      }
      return res.send(bytes);
    }
    return res.type("image/jpeg").send(bytes);
  }
  res.sendFile(
    src.slice("/media/".length),
    { root: "private/media" },
    (err) => {
      if (!err) return;
      if (res.headersSent) return next(err);
      const status = err.code === "ENOENT" ? 404 : err.status || 500;
      res.status(status).json({ message: "Image unavailable" });
    },
  );
}
app.get("/api/agency/calendar-photo/:id/:ref", agencyOnly, (req, res, next) => {
  const src = calendarPhoto(db, req.find(req.params.id), req.params.ref);
  check(src, "Image not found", 404);
  res.set("Cross-Origin-Resource-Policy", "same-origin");
  return serveImage(src, res, next);
});
app.get("/media/:file", (req, res, next) => {
  const src = "/media/" + req.params.file;
  const owners = db.clients.filter((c) => c.library?.includes(src));
  const [c] = owners;
  check(
    owners.length === 1 &&
      c.library.filter((s) => s === src).length === 1 &&
      req.allowed(c) &&
      (!preview || !held(c)) &&
      (!c.demo || req.agency) &&
      (!req.reviewer ||
        c.posts.some((p) => pending(c, p) && p.media?.includes(src))),
    "Image not found",
    404,
  );
  return serveImage(src, res, next);
});
const text = (a, n = 10000) =>
  String(a || "")
    .trim()
    .slice(0, n);
const https = (s) => {
  try {
    let u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password;
  } catch {
    return false;
  }
};
// Compare just the workspace roster without replacing posts or profile matches.
app.get("/api/agency/zuops-workspaces", agencyOnly, async (_req, res) => {
  const { workspaces } = await zuops("list_workspaces", {});
  check(Array.isArray(workspaces), "Could not read ZUOPS workspaces.", 502);
  const { brands = [] } = await zuops("list_brands", {});
  const live = directory(
    { workspaces, profiles: [], accounts: [], posts: [] },
    brands,
  );
  res.json(
    workspaces.map(({ id, name, website }) => ({
      id,
      name,
      website: https(website)
        ? website
        : live.find((c) => c.workspace === id)?.website || undefined,
    })),
  );
});
app.get("/api/agency/website-import", agencyOnly, (_req, res) => {
  const grant = grantSnapshot().zuops;
  res.json({
    ...importStatus(db),
    available: !!(durable && process.env.CRON_SECRET),
    signInBy: grant?.refresh_token ? undefined : grant?.until || undefined,
  });
});
app.post("/api/agency/website-import", agencyOnly, (req, res) => {
  check(
    durable && process.env.CRON_SECRET,
    "Scheduled website reads aren't configured.",
    503,
  );
  check(connected().zuops, "Connect ZUOPS first.");
  const { ids, tomorrow } = req.body || {};
  check(Array.isArray(ids) && ids.length <= 100, "Select up to 100 clients.");
  const clients = ids.map((id) => {
    const c = req.find(id);
    check(c.workspace && !c.demo && !c.agencyOnly, "Choose ZUOPS clients.");
    return c;
  });
  startImport(
    db,
    clients.filter((c) => https(c.website)),
    tomorrow === true,
    Date.now(),
    req.body.refresh === true,
  );
  res.json(importStatus(db));
});
// The Vercel cron is authorized for this single route only. Claim a short
// lease under the ordinary workspace lock, then perform the slow reads.
app.get("/api/agency/website-worker", async (req, res) => {
  check(req.websiteWorker, "Access denied.", 403);
  if (
    !db.websiteImport ||
    db.websiteImport.resume > Date.now() ||
    !importStatus(db).remaining
  ) {
    req.workerIdle = true;
    return res.json({ processed: 0 });
  }
  check(connected().zuops, "Connect ZUOPS first.", 503);
  const auth = await credentials("zuops");
  const batch = claimSites(db);
  if (!batch.length) return res.json({ processed: 0 });
  req.afterCommit = async () => {
    try {
      const results = await Promise.all(
        batch.map(async (job) => ({
          lease: job.lease,
          result: await readSite(job, (name, args) => zuops(name, args, auth)),
        })),
      );
      await updateWorkspace((latest) => completeSites(latest, results));
      res.json({ processed: batch.length });
    } catch {
      res.status(503).json({ message: "Website import could not be saved." });
    }
  };
  res.end();
});
// Read only websites already assigned to these ZUOPS workspaces. Importing
// the results uses the usual fill action against the newest database state.
app.post("/api/agency/websites", agencyOnly, async (req, res) => {
  const { ids, checkOnly } = req.body || {};
  check(
    Array.isArray(ids) &&
      ids.length > 0 &&
      ids.length <= 4 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => typeof id === "string"),
    "Choose up to four different clients per request.",
  );
  const targets = ids.map((id) => {
    const c = req.find(id);
    check(c.workspace && !c.demo && !c.agencyOnly, "Choose a ZUOPS client.");
    return { id, workspace_id: c.workspace, website: c.website };
  });
  check(connected().zuops, "Connect ZUOPS first.");
  const auth = await credentials("zuops");
  const inspect = async ({ id, workspace_id, website }) => {
    const post = (action, fields = {}) =>
      zuops("social_posting", { action, workspace_id, ...fields }, auth);
    let requested = false;
    try {
      if (checkOnly !== true) {
        if (!https(website)) return { id, status: "missing" };
        if (dbQueued.has(id)) return { id, status: "queued" };
        await post("read_website", { website, start: false });
        requested = true;
      }
      const overview = await post("overview");
      const site = overview.website || {};
      const guess =
        checkOnly === true && !website && !site.url
          ? await post("website_guess").catch(() => null)
          : null;
      const business =
        checkOnly === true && !website && !site.url
          ? await zuops("get_workspace", { workspace_id }, auth).catch(
              () => null,
            )
          : null;
      const workspace = business?.workspace || business;
      const suggestion = [
        guess?.website,
        guess?.url,
        guess?.website_guess,
        guess?.website_url,
        workspace?.website,
        workspace?.website_url,
        workspace?.business_website,
      ].find((x) => typeof x === "string" && x.length > 0);
      return {
        id,
        requested,
        status: site.status || "unknown",
        website: https(site.url) ? site.url : undefined,
        suggestion:
          typeof suggestion === "string" ? text(suggestion, 300) : undefined,
        readAt: site.read_at,
        services: overview.knows?.offerings?.length || 0,
        error: site.error ? text(site.error, 160) : undefined,
      };
    } catch (error) {
      return {
        id,
        requested,
        status: atLimit(error.siteError)
          ? "limit"
          : requested
            ? "unconfirmed"
            : "failed",
        error: error.siteError || "ZUOPS could not confirm this read.",
      };
    }
  };
  const dbQueued = new Set(
    importStatus(db)
      .jobs.filter((j) => ["reading", "waiting"].includes(j.state))
      .map((j) => j.id),
  );
  const run = async () => res.json(await Promise.all(targets.map(inspect)));
  if (!hosted) return run();
  req.afterCommit = run;
  res.end();
});
const statuses = [
  "Draft",
  "In review",
  "Approved",
  "Changes requested",
  "Scheduled",
];
function validatePost(c, input, old) {
  const { caption, media = [], when = "", accounts = [] } = input;
  check(typeof caption === "string" && caption.trim(), "Enter a caption.");
  check(caption.length <= captionMax, captionLengthIssue);
  check(typeof when === "string", "Use a valid date and time.");
  check(
    !when ||
      (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when) &&
        Number.isFinite(Date.parse(when))),
    "Use a valid date and time.",
  );
  check(
    Array.isArray(media) &&
      media.length <= 10 &&
      media.every(
        (m) =>
          https(m) ||
          c.library?.includes(m) ||
          (c.demo && /^\/bakery\/\d+.webp$/.test(m)),
      ),
    "Choose up to 10 photos from this client or use HTTPS links.",
  );
  check(
    Array.isArray(accounts) &&
      accounts.every((id) => c.accounts.some((a) => a.id === id)),
    "Choose accounts for this client only.",
  );
  return {
    ...old,
    id: old?.id || randomUUID(),
    caption,
    when,
    media,
    accounts: [...new Set(accounts)],
    revision: (old?.revision || 0) + 1,
  };
}
const busy = new Set();
const readLocalImage = (src) => fs.promises.readFile("private" + src);
// The claim is saved before this runs. Provider work then happens outside the
// workspace transaction, and its outcome is applied to the latest workspace.
function afterClaim(req, res, client, id, { attempt }, run) {
  const apply = (outcome) => {
    const c = db.clients.find((row) => row.id === client && !row.agencyOnly);
    const result = settle(c, id, attempt, outcome);
    if (result.posts) commitClient(c, { ...c, posts: result.posts });
    if ((result.status || 200) >= 400)
      return [result.status, { message: result.message }];
    // The outcome is saved either way. Only show it to a current session.
    if (!preview && !validSession(req.session))
      return [403, { message: "Sign in again to see the result." }];
    return [
      200,
      { ...view(req, c), ...(result.notice ? { notice: result.notice } : {}) },
    ];
  };
  const finish = async () => {
    let status, body;
    try {
      const outcome = await run();
      [status, body] = hosted
        ? await transact(app, () => apply(outcome))
        : apply(outcome);
    } catch (error) {
      console.error("SDM delivery not recorded", error.code || error.name);
      [status, body] = [
        503,
        {
          message:
            "SDM couldn’t record the answer from Zernio. The post is on hold. Open it and choose Check Zernio.",
        },
      ];
    }
    res.status(status).json(body);
  };
  if (!hosted) return finish();
  req.afterCommit = finish;
  res.end();
}
app.post("/api/change/:id", async (req, res) => {
  const c = req.find(req.params.id),
    { action, input = {} } = req.body;
  check(
    !busy.has(c.id) && !busy.has("*"),
    "Another update is in progress. Try again in a moment.",
    409,
  );
  check(!c.agencyOnly, "Cross-profile posts are read-only.");
  guardClaims(c, action, input);
  check(
    !held(c) ||
      action === "revoke" ||
      (action === "brand" && !Object.hasOwn(input, "connectUrl")),
    "Resolve this profile match and sync posts before making changes.",
    409,
  );
  busy.add(c.id);
  try {
    if (req.reviewer) {
      const staged = {
        ...c,
        posts: c.posts.map((p) => (p.id === input?.id ? { ...p } : p)),
      };
      reviewDecision(staged, action, input);
      if (action === "approve")
        await withInfo(c, [staged.posts.find((p) => p.id === input.id)], true);
      requireCurrent(req, c);
      commitClient(c, staged);
      return res.json(view(req, c));
    } else if (action === "link" || action === "revoke") {
      check(!preview, "Set an agency password before sharing client access.");
      check(req.agency, "Agency access required.");
      // "review" and an omitted kind are legacy full editor links.
      const { kind = "review" } = input;
      check(
        ["review", "reviewer", "connect"].includes(kind),
        "Choose a client access type.",
      );
      check(
        !c.demo || action === "revoke",
        "Links are unavailable in practice.",
      );
      const field =
        kind === "connect"
          ? "connectLink"
          : kind === "reviewer"
            ? "reviewerLink"
            : "link";
      c[field] =
        action === "link"
          ? { token: secret(), expires: Date.now() + 14 * 86400000 }
          : null;
    } else if (action === "brand") {
      const patch = brandPatch(input, req.agency || c.demo);
      if (Object.hasOwn(input, "creativeKit")) {
        check(
          req.agency || c.demo,
          "Only the agency can change the brand kit.",
          403,
        );
        patch.creativeKit = validatedKit(c, input.creativeKit);
      }
      if (req.agency && "connectUrl" in input) {
        check(
          !input.connectUrl || https(input.connectUrl),
          "Use an HTTPS connect link.",
        );
        patch.connectUrl = text(input.connectUrl);
      }
      Object.assign(c, patch);
    } else if (action === "invite") {
      check(
        req.agency &&
          !c.demo &&
          c.profiles.includes(input.profileId) &&
          socials.includes(input.platform),
        "Select a Zernio profile and network.",
      );
      const { data } = await zernio("connections/invites", "POST", {
        platform: input.platform,
        profileId: input.profileId,
      });
      const [invite] = activeInvites(
        [{ ...data, platform: input.platform, profileId: input.profileId }],
        c.profiles,
      );
      check(invite, "Check your invitations in Zernio.");
      c.invites = [invite, ...(c.invites || [])];
    } else if (action === "accounts") {
      check(req.agency && !preview, "Agency access required.", 403);
      check(connected().zernio, "Connect Zernio in Settings first.", 409);
      foundAccounts(db, c, []);
      const rows = [];
      for (const id of c.profiles)
        rows.push(
          ...(await listAll("accounts?profileId=" + encodeURIComponent(id))),
        );
      const invites = await listAll("connections/invites");
      requireCurrent(req, c);
      const { accounts, added } = foundAccounts(db, c, rows);
      c.accounts = accounts;
      c.invites = activeInvites(invites, c.profiles);
      for (const a of added)
        if (!db.profileHistory.some(([key]) => key === "account:" + a.id))
          db.profileHistory.push(["account:" + a.id, c.id]);
    } else if (action === "profile") {
      check(
        req.agency && !c.demo && !c.profiles.length,
        "This workspace already has a profile.",
      );
      const { data } = await zernio("profiles", "POST", {
        name: c.name,
        timezone: c.zone,
      });
      check(data?.id, "Could not confirm the profile. Sync before retrying.");
      c.profiles = [data.id];
      db.profileHistory.push(["profile:" + data.id, c.id]);
    } else if (action === "fill") {
      check(
        req.agency && c.workspace,
        "Agency access to a ZUOPS workspace required.",
        403,
      );
      check(connected().zuops, "Connect ZUOPS first.");
      const { context, partial } = await missingBrandFields(c, true);
      const added = Object.keys(context).filter((k) =>
        ["about", "services", "voice", "website", "google"].includes(k),
      );
      Object.assign(c, context);
      save();
      return res.json({ added, partial, services: !!c.services });
    } else if (action === "setup" || action === "website") {
      check(req.agency && c.workspace, "Select a ZUOPS workspace.");
      const workspace_id = c.workspace;
      if (action === "website") {
        check(https(input.website), "Enter a valid HTTPS website.");
        await zuops("social_posting", {
          action: "read_website",
          website: input.website,
          workspace_id,
          start: false,
        });
        c.website = input.website;
      }
      const overview = await zuops("social_posting", {
        action: "overview",
        workspace_id,
      });
      applyOverview(c, overview);
      const google = await zuops("google_business", {
        action: "profiles",
        workspace_id,
      }).catch(() => null);
      applyGoogleProfiles(c, google);
    } else if (action === "generate" || action === "month-captions") {
      if (action === "month-captions") {
        check(req.agency && !c.demo, "Agency login required.", 403);
        check(
          Number.isInteger(input.count) && input.count >= 1 && input.count <= 7,
          "Request 1–7 captions per batch.",
        );
      }
      check(c.workspace, "Choose a ZUOPS workspace for live AI generation.");
      const { context } = await missingBrandFields(c);
      const brief = writingBrief(
        { ...c, ...context },
        input.topic,
        action === "month-captions",
      );
      const plan = await zuops("social_studio", {
        action: "plan",
        workspace_id: c.workspace,
        brief,
        count: Math.min(Math.max(Number(input.count) || 1, 1), 7),
        format: "image",
      });
      // Keep editable suggestions whole, even when the post must be shortened.
      // Treat unreasonably large responses as missing, not as clipped text.
      const captions = Array.isArray(plan.posts)
        ? plan.posts.slice(0, 7).map((p) => {
            const suggestion =
              typeof p?.caption === "string" ? p.caption.trim() : "";
            return suggestion.length <= captionMax * 2 ? suggestion : "";
          })
        : [];
      // Preserve positions: blank responses must not shift later captions to earlier dates.
      if (action === "month-captions")
        return res.json({ ideas: captions.slice(0, input.count) });
      const ideas = captions.filter(Boolean);
      check(ideas.length, "ZUOPS did not return captions.");
      Object.assign(c, context, { ideas });
    } else if (action === "attach-graphics") {
      check(req.agency, "Agency login required.", 403);
      commitClient(c, { ...c, posts: attachGraphics(c, input) });
      return res.json(view(req, c));
    } else if (action === "move-dates") {
      check(
        req.agency || c.demo,
        "Only the agency can move calendar batches.",
        403,
      );
      c.posts = moveDates(c, input?.rows);
    } else if (action === "add-networks") {
      check(req.agency && !preview && !readOnly, "Agency login required.", 403);
      check(
        Array.isArray(input?.rows) &&
          input.rows.length <= 10 &&
          input.rows.every(
            (row) =>
              row &&
              !row.id &&
              Array.isArray(row.media) &&
              row.media.length <= 10,
          ),
        "Check network drafts.",
      );
      const enriched = await editionMedia(c, input, true);
      const posts = saveAdditions(enriched, input, randomUUID);
      requireCurrent(req, c);
      commitClient(c, { ...enriched, posts });
      return res.json(view(req, c));
    } else if (action === "check-delivery") {
      check(req.agency && !preview && !readOnly, "Agency login required.", 403);
      const open = c.posts.filter((p) => p.id === input?.id && p.dispatch);
      check(open.length === 1, "This post is no longer on hold.", 409);
      const auth = await credentials("zernio");
      const [post] = open;
      return await afterClaim(req, res, c.id, post.id, post.dispatch, () =>
        recheckDelivery(post, auth, waitFor(post.dispatch)),
      );
    } else if (action === "editions") {
      check(
        Array.isArray(input?.rows) && input.rows.length <= 11,
        "Check the platform versions.",
      );
      const enriched = await editionMedia(c, input);
      const posts = savedEditions(enriched, input, randomUUID);
      requireCurrent(req, c);
      commitClient(c, { ...enriched, posts });
      return res.json(view(req, c));
    } else if (action === "import") {
      if (input.monthly !== undefined)
        check(req.agency || c.demo, "Agency login required.", 403);
      check(
        Array.isArray(input.rows) &&
          input.rows.length &&
          input.rows.length <= 100,
        "Import 1–100 posts at a time.",
      );
      const drafts = input.rows.map((row) => ({
        ...validatePost(c, row),
        ...(input.monthly ? { monthlyPlan: true } : {}),
        status: input.review === true ? "In review" : "Draft",
        ...(input.review === true
          ? { reviewRequestedAt: new Date().toISOString() }
          : {}),
      }));
      if (input.monthly !== undefined) {
        check(
          input.monthly && typeof input.monthly === "object",
          "Choose a month.",
        );
        const conflict = monthlyConflict(
          c,
          input.monthly,
          drafts,
          input.review === true,
        );
        check(!conflict, conflict, 409);
      }
      const staged =
        input.review === true ? await withInfo(c, drafts, true) : { ...c };
      if (input.review === true) {
        for (const [i, row] of drafts.entries()) {
          const issue =
            captionIssue(c, row.caption) || editionIssue(staged, row);
          check(!issue, `Post ${i + 1}: ${issue}`);
        }
      }
      requireCurrent(req, c);
      commitClient(c, { ...staged, posts: [...drafts, ...c.posts] });
      return res.json(view(req, c));
    } else {
      check(
        [
          "draft",
          "review",
          "approve",
          "revise",
          "schedule",
          "delete",
          "unschedule",
          "unschedule-image",
        ].includes(action),
        "Unknown action.",
      );
      const old = input.id ? c.posts.find((p) => p.id === input.id) : null;
      check(
        !old || !forAgencyOnly(c, old),
        "This historical post is read-only.",
        403,
      );
      check(
        !input.id ||
          (old &&
            c.posts.filter((x) => x.id === input.id).length === 1 &&
            old.revision === input.revision &&
            old.version === input.version),
        "This post changed. Reopen it before editing.",
        409,
      );
      check(!old || statuses.includes(old.status), "This post is read-only.");
      if (action === "unschedule-image") {
        check(
          req.agency && !preview && !readOnly && !c.demo,
          "Sign in to change scheduled images.",
          403,
        );
        check(
          !busy.has(connectionUpdate) &&
            old?.remote === true &&
            old.status === "Scheduled" &&
            input.zone === c.zone &&
            input.postImport === (db.postsSyncedAt || null),
          "Reopen the scheduled post.",
          409,
        );
        let media;
        try {
          media = scheduledImages(c, input, input.imageChange);
        } catch (e) {
          check(false, e.message, 409);
        }
        const draft = validatePost(c, { ...old, when: "", media }, old);
        draft.status = "Draft";
        draft.localReview = true;
        delete draft.reviewRequestedAt;
        // Unchanged external references stay display-only. Verify the selected
        // upload (and every local sibling) before any provider operation.
        const next = await withInfo(
          c,
          [{ media: media.filter(localAsset) }],
          true,
        );
        for (const platform of networkNames(c, old)) {
          const errors = checkNetwork(
            next,
            { caption: "Image", media: [input.imageChange.src] },
            platform,
          );
          check(!errors.length, errors[0]);
        }
        const keys = media.map((src) => next.assetInfo[src]?.digest || src);
        check(
          new Set(keys).size === keys.length,
          "Remove duplicate images first.",
        );
        if (old.edition) {
          const issue = editionIssue(next, draft);
          check(!issue, issue);
        }
        const authorize = () => requireCurrent(req, c);
        authorize();
        draft.version = await unscheduleForImage(c, old, authorize);
        authorize();
        commitClient(c, {
          ...next,
          posts: [draft, ...c.posts.filter((x) => x !== old)],
        });
        return res.json(view(req, c));
      }
      const publish =
        action === "schedule" ||
        (old?.remote && ["unschedule", "delete"].includes(action));
      check(
        !publish || req.agency || c.demo,
        "Only the agency can change a live Zernio post.",
      );
      check(
        action !== "schedule" || req.agency || c.demo,
        "The agency schedules approved posts.",
      );
      check(
        action !== "schedule" || old?.status === "Approved",
        "Approve this version before scheduling.",
      );
      check(
        old?.status !== "Scheduled" ||
          ["unschedule", "delete"].includes(action),
        "Unschedule before editing.",
      );
      check(
        action !== "unschedule" || old?.status === "Scheduled",
        "This post is not scheduled.",
      );
      check(action !== "delete" || old, "Post not found.");
      const remaining = action === "delete" ? afterDeletion(c, old) : null;
      let p = validatePost(
        c,
        ["schedule", "unschedule", "delete"].includes(action) ? old : input,
        old,
      );
      p.status = {
        draft: "Draft",
        review: "In review",
        approve: "Approved",
        revise: "Changes requested",
        schedule: "Scheduled",
        unschedule: "Draft",
      }[action];
      if (action === "revise") {
        p.note = text(input.note, 1500);
        check(p.note, "Tell the team what to change.");
      }
      if (action === "review") p.reviewRequestedAt = new Date().toISOString();
      else delete p.reviewRequestedAt;
      if (action === "approve") p.note = "";
      if (action === "unschedule") p.when = "";
      if (["review", "approve", "schedule"].includes(action)) {
        const issue =
          captionIssue(c, p.caption) || (old?.monthlyPlan && reviewIssue(c, p));
        check(!issue, issue);
      }
      if (
        (old?.edition && ["draft", "revise"].includes(action)) ||
        ["approve", "review"].includes(action)
      ) {
        const next = await withInfo(
          c,
          [p],
          action === "approve" || action === "review",
        );
        requireCurrent(req, c);
        const reason = editionIssue(next, p);
        check(!reason, reason);
        const posts = [p, ...c.posts.filter((x) => x !== old)];
        if (old?.remote) p.localReview = true;
        commitClient(c, { ...next, posts });
        return res.json(view(req, c));
      }
      if (action === "schedule") {
        const reason = publishIssue(await withInfo(c, [p], true), p);
        requireCurrent(req, c);
        check(!reason, reason);
        const { needsTime, needsChannel } = readiness(c, p);
        check(
          !needsTime && !needsChannel,
          "Choose a valid time at least one minute in the future and connected accounts.",
        );
      }
      if (old?.remote && !publish) p.localReview = true;
      if (!c.demo && publish && !old.remote) {
        guardTwins(c, old);
        const job = await prepareDelivery(
          c,
          old,
          hosted ? readImage : readLocalImage,
        );
        requireCurrent(req, c);
        const { dispatch, posts } = claim(c, old);
        commitClient(c, { ...c, posts });
        // Await, so a local workspace stays busy until the outcome is saved.
        return await afterClaim(req, res, c.id, old.id, dispatch, () =>
          deliver(job, dispatch),
        );
      }
      if (!c.demo && publish) {
        const result = await sendPost(
          c,
          p,
          action,
          old,
          hosted ? readImage : readLocalImage,
        );
        if (action !== "delete") {
          p.remote = true;
          p.localReview = false;
          p.id = result.id;
          p.version = result.updatedAt;
          if (result.status)
            check(
              result.status === (action === "schedule" ? "scheduled" : "draft"),
              "Confirm the status in Zernio and sync.",
            );
        }
      }
      if (remaining) {
        requireCurrent(req, c);
        commitClient(c, { ...c, posts: remaining });
        return res.json(view(req, c));
      }
      if (old) c.posts = c.posts.filter((x) => x !== old);
      if (old && old.id !== p.id)
        c.posts = c.posts.map((r) =>
          r.sourcePost === old.id && !r.agencyOnly
            ? { ...r, sourcePost: p.id }
            : r,
        );
      c.posts.unshift(p);
    }
    save();
    res.json(view(req, c));
  } finally {
    busy.delete(c.id);
  }
});
// A local review overlay is not provider content. If a profile moves or a
// new version arrives, keep the edited copy in the original agency archive.
function localCopies(c, retained = new Set()) {
  return c.posts.flatMap((p) => {
    if (!p.remote) return [p];
    if (!p.localReview || retained.has(p)) return [];
    const { edition, editionPlatform, sourcePost, ...archived } = p;
    return [
      {
        ...archived,
        id: randomUUID(),
        remote: false,
        agencyOnly: true,
        status: "Draft",
        archivedReview: true,
      },
    ];
  });
}
// Neither preview nor comparison refreshes OAuth or reads a provider.
// Bind the confirmation to this agency session and connection configuration.
function previewSync(req, expires, match, verifyAll = false) {
  check(!readOnly, "A writable agency workspace is required.", 403);
  check(!busy.size, "Finish the current update first.", 409);
  const sources = connected();
  check(
    sources.zuops || sources.zernio,
    "Connect ZUOPS or Zernio in Settings first.",
    409,
  );
  // A match confirmation is valid only for that exact saved choice, not
  // another operator's newer choices or a workspace-only import.
  if (match !== undefined) {
    check(
      sources.zernio,
      "Connect Zernio in Settings to verify profiles.",
      409,
    );
    check(
      typeof match?.id === "string" && typeof match?.revision === "string",
      "Reload the saved match.",
      409,
    );
    const current = matchReview(db, match.id);
    check(
      current.state === "pending" &&
        !current.problem &&
        current.revision === match.revision,
      "The saved match changed. Check its status before syncing.",
      409,
    );
  }
  const saved = sources.zernio ? pendingImpact(db) : null;
  if (verifyAll)
    check(
      match === undefined && saved?.groups.length,
      "No saved groups to verify. Refresh account health.",
      409,
    );
  const impact = syncImpact(db, sources, {
    ...reportOptions,
    displayNames: verifyAll ? workspaceLabels(db) : null,
    expires,
    seal: (value) =>
      createHmac("sha256", keyring)
        .update("SDM sync impact v1:")
        .update(
          JSON.stringify([
            req.session,
            verifyAll,
            saved?.binding,
            match && [match.id, match.revision],
            lock?.iv,
            providerNames.map((name) => [
              name,
              connectionMode(name),
              process.env[name.toUpperCase() + "_API_KEY"],
            ]),
          ]),
        )
        .update(value)
        .digest("hex"),
  });
  if (verifyAll) delete impact.blockers;
  return { ...impact, pendingGroups: saved?.groups || [] };
}
app.get("/api/agency/sync-impact", agencyOnly, (req, res) => {
  const match = Object.hasOwn(req.query, "match")
    ? { id: req.query.match, revision: req.query.revision }
    : undefined;
  const impact = previewSync(
    req,
    undefined,
    match,
    req.query.verifyAll === "1",
  );
  if (match)
    impact.otherPending = db.matchSets.filter(
      (s) => s.state === "pending" && !s.members.includes(match.id),
    ).length;
  res.json(impact);
});
app.post("/api/sync", agencyOnly, async (req, res) => {
  check(!busy.size, "Finish the current update first.", 409);
  const { confirm, revision, expires } = req.body || {};
  check(
    confirm === true &&
      typeof revision === "string" &&
      Number.isSafeInteger(expires),
    "Preview the sync impact before confirming. Reload if this page is out of date.",
    409,
  );
  const impact = previewSync(
    req,
    expires,
    req.body.match,
    req.body.verifyAll === true,
  );
  check(
    impact.revision === revision,
    "Sync impact changed. Review an updated preview.",
    409,
  );
  const { zuops: zu, zernio: z } = impact.sources;
  busy.add("*");
  try {
    const workspaces = zu
      ? (await zuops("list_workspaces", {})).workspaces
      : db.clients
          .filter((c) => c.workspace && !c.matchMissing)
          .map((c) => ({ ...c, timezone: c.zone }));
    const b = zu ? (await zuops("list_brands", {})).brands : brands;
    const profiles = z ? await listAll("profiles") : [];
    const accounts = z ? await listAll("accounts") : [];
    const invites = z ? await listAll("connections/invites") : [];
    // Capture the start, not completion: a paginated read may span month-end.
    const postsStarted = new Date().toISOString();
    const posts = z ? await listAll("posts") : [];
    const owners = profileOwners(db);
    const fresh = directory(
      { workspaces, accounts, posts, profiles },
      b,
      owners,
      db.clients,
    );
    const next = structuredClone(db.clients).filter((c) => !z || !c.agencyOnly);
    if (z) {
      const archive = providerArchive(fresh, posts, accounts);
      if (archive) next.push(archive);
    }
    for (let c of fresh.filter((c) => !c.demo)) {
      let old = next.find((o) => o.id === c.id);
      if (!old) {
        next.push(c);
        old = c;
      }
      if (
        old.name !== c.name &&
        ((zu && c.workspace) || (z && !old.workspace))
      ) {
        // Don't report a renamed workspace against a previous profile match.
        old.name = c.name;
        if (!z && old.profiles?.length) old.reportingHold = true;
      }
      if (zu && c.workspace) {
        old.workspace = c.workspace;
        old.website = old.website || c.website;
        old.industry = old.industry || c.industry;
        old.about = old.about || c.about;
      }
      if (z) {
        // Keep saved local drafts and newly imported wall times in the same zone.
        if (old.zone !== c.zone)
          c.posts = fromRemote({ ...c, zone: old.zone }, posts);
        const retained = new Set();
        for (const post of c.posts) {
          const was = old.posts.find((p) => p.id === post.id);
          if (
            was?.remote &&
            was.edition &&
            !was.agencyOnly &&
            !post.agencyOnly &&
            networkNames(c, post).length === 1 &&
            networkNames(c, post)[0] === was.editionPlatform &&
            was.accounts.length === post.accounts.length &&
            was.accounts.every((id) => post.accounts.includes(id))
          ) {
            post.edition = was.edition;
            post.editionPlatform = was.editionPlatform;
            if (was.sourcePost) post.sourcePost = was.sourcePost;
            if (
              was.version === post.version &&
              was.caption === post.caption &&
              !was.localReview
            )
              post.media = was.media;
          }
          if (
            was?.remote &&
            !was.agencyOnly &&
            !post.agencyOnly &&
            [...(was.accounts || []), ...post.accounts].every((id) =>
              c.accounts.some((a) => a.id === id),
            ) &&
            was.version === post.version &&
            ["Draft", "In review"].includes(post.status)
          ) {
            retained.add(was);
            Object.assign(post, was);
          }
        }
        old.posts = settleFromSync(old, c, posts);
        const local = localCopies(old, retained);
        delete old.reportingHold;
        if (old.google === accountListings(old))
          old.google = accountListings({ ...old, accounts: c.accounts });
        old.accounts = c.accounts;
        old.profiles = c.profiles;
        old.posts = [...local, ...c.posts];
        old.invites = activeInvites(invites, c.profiles);
      }
    }
    if (z)
      for (const o of next.filter(
        (o) => !o.demo && !o.agencyOnly && !fresh.some((c) => c.id === o.id),
      )) {
        o.profiles = [];
        if (o.google === accountListings(o))
          o.google = accountListings({ ...o, accounts: [] });
        o.accounts = [];
        o.invites = [];
        o.posts = localCopies(o);
        delete o.link;
        delete o.reviewerLink;
        delete o.connectLink;
        delete o.connectUrl;
      }
    const snapshot = {
      ...db,
      clients: next,
      syncId: randomUUID(),
      syncedAt: new Date().toISOString(),
    };
    if (zu)
      for (const c of next)
        if (c.workspace)
          c.matchMissing = !workspaces.some((w) => w.id === c.id);
    if (z) {
      // Screening needs strict expiration evidence even for invitations
      // with no shareable URL. Do not change ordinary matching semantics.
      const checkedAt = new Date();
      const pending = new Set(
        invites
          .filter(
            (i) =>
              invitationOpen({ ...i, expiresAt: null }) &&
              pendingExpiry(i, checkedAt),
          )
          .map((i) => i.profileId),
      );
      const holds = next
        .filter((c) => c.profiles.some((id) => pending.has(id)))
        .map((c) => c.id);
      if (holds.length) snapshot.audienceHolds = holds;
      else delete snapshot.audienceHolds;
      snapshot.postsSyncedAt = postsStarted;
      snapshot.profileLabels = profiles.map((p) => ({
        id: p.id,
        name: profileLabel(p),
      }));
    }
    refreshMatches(
      snapshot,
      z,
      new Set(invites.filter(invitationOpen).map((i) => i.profileId)),
      db,
    );

    if (z) snapshot.postAbsences = postAbsences(db, snapshot, posts);
    save(snapshot);
    db = snapshot;
    res.json({ ok: true });
  } finally {
    busy.delete("*");
  }
});
app.use(["/api", "/media"], (req, res) => res.sendStatus(404));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (!err.status) console.error(err.name, err.code || "Request failed");
  res.status(err.status || 500).json({
    message: err.status
      ? err.message
      : err.code === "LIMIT_FILE_SIZE"
        ? "Photos must be under 12 MB."
        : "Could not complete the request. Check your connection and try again.",
  });
});
export default app;
if (!hosted) {
  if (
    production ||
    (args.includes("--preview") && fs.existsSync("dist/index.html"))
  ) {
    app.use(express.static("dist"));
    app.get("/{*path}", (req, res) =>
      res.sendFile("dist/index.html", { root: process.cwd() }),
    );
  } else {
    const { createServer } = await import("vite");
    app.use(
      (
        await createServer({
          root: "client",
          server: {
            middlewareMode: true,
            hmr: lan ? undefined : { host: "127.0.0.1" },
            allowedHosts: true,
            fs: {
              allow: [
                process.cwd() + "/client",
                process.cwd() + "/node_modules",
              ],
            },
          },
        })
      ).middlewares,
    );
  }
  const host =
    args.includes("--loopback") || (preview && !lan) ? "127.0.0.1" : "0.0.0.0";
  const server = app.listen(port, host, () =>
    console.log(
      "SDM Social listening at http://localhost:" + server.address().port + "/",
    ),
  );
}
