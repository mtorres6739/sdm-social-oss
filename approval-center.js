import { editionIssue } from "./client/network-rules.js";
import { createHmac, randomUUID } from "node:crypto";
import { accountHealth, healthRef } from "./account-health.js";
import { savedMedia } from "./calendar-agent.js";
import {
  calendarPosts,
  hasPlaceholder,
  reviewIssue,
  localSlot,
  localNow,
} from "./client/planning.js";
import { captionIssue, normalized } from "./client/brand.js";
import { captionMax } from "./client/post-tools.js";
import { reviewTime, reviewAges } from "./client/approvals.js";
import { reconciledRoster } from "./audience-readiness.js";
import { pending } from "./reviewer.js";

const lifetime = 10 * 60 * 1000;
const opaque = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const text = (s) => typeof s === "string" && !!normalized(s);
const actual = (c) => !c.demo && !c.agencyOnly;
const changed = "The review queue changed. Check the saved workspace again.";
function requireThat(value, message = changed, status = 409) {
  if (!value) throw Object.assign(Error(message), { status });
}
function seal(auth, kind, data) {
  return createHmac("sha256", auth.key)
    .update(
      JSON.stringify(["SDM approval center v1", auth.session, kind, data]),
    )
    .digest("hex");
}
function counts(values) {
  const result = new Map();
  for (const item of values) result.set(item, (result.get(item) || 0) + 1);
  return result;
}

function roster(db, auth, now) {
  const snapshot = accountHealth(db, now);
  const health = new Map(snapshot.rows.map((h) => [h.id, h]));
  const classify = savedMedia(db);
  const clients = db.clients.filter(actual);
  const grants = counts(
    db.clients.flatMap((c) =>
      [c.reviewerLink, c.link, c.connectLink]
        .map((l) => l?.token)
        .filter(Boolean),
    ),
  );
  return {
    auth,
    now,
    health,
    postsSyncedAt: snapshot.postsSyncedAt,
    clients,
    classify,
    grants,
    sets: db.matchSets || [],
    reconciled: new Map(
      reconciledRoster(db).clients.map((c) => [c.id, c.matchState]),
    ),
    // Practice account IDs are platform names (e.g. "facebook"). They
    // are not identifiers in the agency destination directory.
    identifiers: new Set(
      clients
        .flatMap((c) => [
          c.id,
          c.workspace,
          ...c.profiles,
          ...c.accounts.map((a) => a.id),
        ])
        .filter(Boolean)
        .map(normalized),
    ),
  };
}

function channel(a, ids) {
  // Use the same name the reviewer will see. A handle that isn't shown
  // to the reviewer cannot disambiguate identical display names.
  const safe = (s) =>
    text(s) && !ids.has(normalized(s)) && !/https?:\/\//i.test(s);
  return safe(a.platform) && safe(a.displayName)
    ? a.platform.trim() + " · " + a.displayName.trim()
    : "";
}

function inspect(env, c) {
  const { auth, health, classify, now, grants, sets } = env;
  const ref = healthRef(c.id),
    h = health.get(ref);
  requireThat(h);
  const base = { ref, name: h.name };
  const stop = (reason) => ({ row: { ...base, paused: true, reason } });
  if (
    h.category === "matches" ||
    env.reconciled.get(c.id) !== c.matchState ||
    h.issues.includes("ownership") ||
    h.issues.includes("directory") ||
    /^Unnamed workspace(?: ·|$)/.test(h.name)
  )
    return stop("Check identity and profile ownership");
  const groups = sets.filter(
    (g) =>
      g.members.includes(c.id) ||
      g.pairs.some(
        (p) => p.workspace === c.id || c.profiles.includes(p.profile),
      ),
  );
  if (
    (c.matchState || groups.length) &&
    (!h.verified || groups.length !== 1 || groups[0].outstanding?.length)
  )
    return stop("Check profile assignment");
  if (!text(c.zone) || !localNow(c, now).isValid)
    return stop("Check time zone");
  const links = [c.reviewerLink, c.link].filter(Boolean);
  if (
    links.some(
      (l) =>
        !text(l.token) ||
        !/^[a-z0-9]+$/.test(l.token) ||
        grants.get(l.token) !== 1 ||
        !Number.isSafeInteger(l.expires),
    )
  )
    return stop("Check access links");
  const until = (l) => (l?.expires > +now ? l.expires : null);
  const access = { reviewer: until(c.reviewerLink), editor: until(c.link) };
  const visible = calendarPosts(c);
  const ids = counts(c.posts.map((p) => p.id));
  if (
    visible.some(
      (p) =>
        ["Approved", "Changes requested"].includes(p.status) &&
        (typeof p.caption !== "string" ||
          !Array.isArray(p.accounts) ||
          p.accounts.some((id) => !text(id)) ||
          !Array.isArray(p.media) ||
          p.media.some((src) => !text(src)) ||
          (p.when != null && typeof p.when !== "string") ||
          (p.note != null && typeof p.note !== "string")),
    )
  )
    return stop("Check saved approval records");
  if (visible.some((p) => !text(p.id) || ids.get(p.id) !== 1))
    return stop("Check duplicate or missing post identities");

  // Destinations are existing workspace assignments, not name matches.
  // Don't offer ambiguous labels, disconnected accounts or raw identifiers.
  const labels = counts(
    c.accounts.map((a) => normalized(channel(a, env.identifiers))),
  );
  const choices = c.accounts.flatMap((a) => {
    const label = channel(a, env.identifiers);
    if (
      a.status !== "connected" ||
      !text(a.id) ||
      !text(a.profileId) ||
      !c.profiles.includes(a.profileId) ||
      !label ||
      labels.get(normalized(label)) !== 1
    )
      return [];
    return [{ id: a.id, key: seal(auth, "channel", [ref, a.id]), label }];
  });
  const byID = new Map(choices.map((a) => [a.id, a]));
  if (
    c.posts.some(
      (p) =>
        !p.agencyOnly &&
        p.remote &&
        ["Approved", "Changes requested", "In review"].includes(p.status) &&
        (!Array.isArray(p.accounts) || p.accounts.some((id) => !text(id))),
    )
  )
    return stop("Check existing review records");
  const pendingPosts = visible.filter((p) => pending(c, p));
  if (
    pendingPosts.some(
      (p) =>
        typeof p.caption !== "string" ||
        !Array.isArray(p.accounts ?? []) ||
        !Array.isArray(p.media ?? []) ||
        p.accounts?.some((id) => !text(id)) ||
        p.media?.some((src) => !text(src)) ||
        (p.when != null && typeof p.when !== "string"),
    )
  )
    return stop("Check existing review records");
  const ages = reviewAges(pendingPosts, +now);
  const oldest = pendingPosts.reduce((t, p) => {
    const date = reviewTime(p);
    return date <= +now ? Math.min(t, date) : t;
  }, Infinity);
  const drafts = visible.filter(
    (p) => p.status === "Draft" && !p.remote && !p.dispatch,
  );
  const candidates = drafts.map((p) => {
    const reasons = [];
    if (Array.isArray(p.accounts) && p.accounts.length && editionIssue(c, p))
      reasons.push("Check platform version");
    const media = Array.isArray(p.media) ? p.media : [];
    const destinations = Array.isArray(p.accounts) ? p.accounts : [];
    const channels = destinations
      .map((id) => byID.get(id)?.label)
      .filter(Boolean);
    const needs = Array.isArray(p.accounts) && !destinations.length;
    if (
      !Number.isSafeInteger(p.revision) ||
      p.revision < 0 ||
      !Number.isSafeInteger(p.revision + 1) ||
      p.localReview
    )
      reasons.push("Check draft version");
    if (
      !text(p.caption) ||
      p.caption.length > captionMax ||
      hasPlaceholder(p.caption) ||
      hasPlaceholder(normalized(p.caption)) ||
      captionIssue(c, p.caption)
    )
      reasons.push("Check wording");
    if (p.when !== "" && !localSlot(p.when, c.zone)) reasons.push("Check date");
    if (
      !Array.isArray(p.media) ||
      media.length > 10 ||
      media.some((src) => classify(c, src) !== "eligible")
    )
      reasons.push("Check attachments");
    if (
      !Array.isArray(p.accounts) ||
      new Set(destinations).size !== destinations.length ||
      channels.length !== destinations.length ||
      (needs && !choices.length)
    )
      reasons.push("Check destinations");
    return {
      post: p,
      item: {
        key: seal(auth, "draft", [ref, p.id]),
        caption: typeof p.caption === "string" ? p.caption : "",
        when: localSlot(p.when, c.zone) ? p.when : "",
        needs,
        channels,
        reasons,
        photos: Array.isArray(p.media) ? media.length : null,
      },
    };
  });
  const items = candidates
    .map((x) => x.item)
    .sort((a, b) => (a.when || "z").localeCompare(b.when || "z"));
  const count = (predicate) => items.filter(predicate).length;
  const stats = {
    drafts: items.length,
    ready: count((x) => !x.needs && !x.reasons.length),
    assign: count((x) => x.needs && !x.reasons.length),
    blocked: count((x) => x.reasons.length),
    missing: count((x) => x.needs),
    textOnly: count((x) => x.photos === 0),
    mediaCheck: count((x) => x.reasons.includes("Check attachments")),
    imported: visible.filter((p) => p.remote && p.status === "Draft").length,
    changes: visible.filter((p) => p.status === "Changes requested").length,
    approved: visible.filter((p) => p.status === "Approved").length,
    waiting: ages.count,
    overdue: ages.due,
    unknown: ages.unknown,
    oldest: Number.isFinite(oldest) ? oldest : null,
  };
  // Include every queue member, not just the posts about to transition.
  // Role changes, expired grants and a different photo owner invalidate consent.
  const context = seal(auth, "context", [
    base,
    h.assignment,
    h.match,
    c.workspace,
    c.zone,
    c.profiles,
    c.accounts,
    c.posts,
    c.avoidPhrases,
    c.guidelines,
    c.link,
    c.reviewerLink,
    c.connectLink,
    access,
    items,
    stats.overdue,
    stats.unknown,
  ]);
  const row = { ...base, ...stats, context };
  return {
    c,
    row,
    visible,
    health: h,
    assignment: h.assignment,
    access,
    choices,
    candidates,
    detail: {
      row,
      items,
      access,
      zone: c.zone,
      choices: choices.map(({ key, label }) => ({ key, label })),
    },
    pendingPosts,
  };
}
function priority(r) {
  return r.paused
    ? 6
    : r.overdue
      ? 0
      : r.changes
        ? 1
        : r.ready
          ? 2
          : r.assign || r.blocked
            ? 3
            : r.waiting
              ? 4
              : 5;
}
export function approvalOverview(db, auth, now = new Date()) {
  const env = roster(db, auth, now);
  const rows = env.clients.map((c) => inspect(env, c).row);
  rows.sort(
    (a, b) =>
      priority(a) - priority(b) ||
      (a.overdue && b.overdue ? a.oldest - b.oldest : 0) ||
      a.name.localeCompare(b.name) ||
      a.ref.localeCompare(b.ref),
  );
  return { rows, checkedAt: now.toISOString() };
}
// Server-internal: the daily queue must enforce the same holds and
// attribution as the approval center. Never serialize these working records.
export function approvalWork(db, auth, now, ref) {
  const env = roster(db, auth, now);
  return {
    classify: env.classify,
    postsSyncedAt: env.postsSyncedAt,
    entries: env.clients
      .filter((c) => !ref || healthRef(c.id) === ref)
      .map((c) => inspect(env, c)),
  };
}
function current(db, ref, context, auth, now) {
  requireThat(
    opaque(ref) && opaque(context),
    "Choose a current workspace.",
    400,
  );
  const env = roster(db, auth, now);
  const client = env.clients.find((c) => healthRef(c.id) === ref);
  requireThat(client);
  const data = inspect(env, client);
  requireThat(data.row.context === context);
  return data;
}
export function approvalDetail(db, ref, context, auth, now = new Date()) {
  return current(db, ref, context, auth, now).detail;
}

function keys(values, max, min) {
  requireThat(
    Array.isArray(values) &&
      values.length >= min &&
      values.length <= max &&
      new Set(values).size === values.length &&
      values.every(opaque),
    "Check the selected drafts and destinations.",
    400,
  );
}
const validOperation = (id) =>
  typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
function project(db, auth, params, now) {
  const { ref, context, posts, fill, operation, expires } = params;
  keys(posts, 12, 1);
  keys(fill, 12, 0);
  const { c, row, access, choices, candidates, pendingPosts } = current(
    db,
    ref,
    context,
    auth,
    now,
  );
  const channels = fill.map((k) => choices.find((a) => a.key === k));
  requireThat(channels.every(Boolean));
  const selected = posts.map((k) => candidates.find((x) => x.item.key === k));
  requireThat(selected.every((x) => x && !x.item.reasons.length));
  requireThat(
    selected.some((x) => x.item.needs) === !!fill.length,
    "Choose destinations only for unassigned drafts.",
    400,
  );
  const proposed = selected.map(({ post, item }) => {
    const accounts = item.needs ? channels.map((a) => a.id) : post.accounts;
    const issue = editionIssue(c, { ...post, accounts });
    requireThat(!issue, issue, 400);
    requireThat(!reviewIssue(c, { ...post, accounts }));
    return {
      post,
      accounts,
      summary: {
        ...item,
        channels: item.needs ? channels.map((a) => a.label) : item.channels,
        media: post.media,
      },
    };
  });
  const queue = pendingPosts.map((p) => ({
    caption: typeof p.caption === "string" ? p.caption : "",
    photos: p.media?.length || 0,
  }));
  const summary = {
    name: row.name,
    zone: c.zone,
    access,
    queue,
    items: proposed.map((x) => x.summary),
  };
  const revision = seal(auth, "move", [
    ref,
    context,
    posts,
    fill,
    operation,
    expires,
    summary,
  ]);
  return {
    c,
    proposed,
    preview: {
      ref,
      context,
      posts,
      fill,
      operation,
      expires,
      revision,
      summary,
    },
  };
}
export function approvalPreview(
  db,
  auth,
  { ref, context, posts, fill },
  now = new Date(),
) {
  return project(
    db,
    auth,
    {
      ref,
      context,
      posts,
      fill,
      operation: randomUUID(),
      expires: +now + lifetime,
    },
    now,
  ).preview;
}
export function approvalReceipt(db, auth, operation) {
  requireThat(validOperation(operation), "Check the request reference.", 400);
  const key = seal(auth, "receipt", operation);
  const receipt = db.reviewReceipts?.find((x) => x.key === key);
  if (!receipt) return { operation, saved: false };
  const { revision, count, ref, at } = receipt;
  return { operation, saved: true, revision, count, ref, at };
}
export function submitApproval(
  db,
  auth,
  input,
  validatePost,
  now = new Date(),
) {
  const { confirm, operation, revision, expires } = input || {};
  const fields = [
    "confirm",
    "operation",
    "revision",
    "ref",
    "context",
    "posts",
    "fill",
    "expires",
  ];
  requireThat(
    confirm === true &&
      validOperation(operation) &&
      opaque(revision) &&
      Number.isSafeInteger(expires) &&
      Object.keys(input).length === fields.length &&
      fields.every((k) => Object.hasOwn(input, k)),
    "Confirm the exact review batch.",
    400,
  );
  requireThat(
    expires > +now &&
      expires <= +now + lifetime &&
      !approvalReceipt(db, auth, operation).saved,
  );
  const { c, proposed, preview } = project(db, auth, input, now);
  requireThat(preview.revision === revision);
  const at = now.toISOString();
  const replacements = new Map(
    proposed.map(({ post, accounts }) => {
      const next = validatePost(c, { ...post, accounts }, post);
      return [post, { ...next, status: "In review", reviewRequestedAt: at }];
    }),
  );
  const client = { ...c, posts: c.posts.map((p) => replacements.get(p) || p) };
  const receipt = {
    key: seal(auth, "receipt", operation),
    revision,
    count: replacements.size,
    ref: input.ref,
    at,
  };
  const next = {
    ...db,
    clients: db.clients.map((x) => (x === c ? client : x)),
    reviewReceipts: [
      receipt,
      ...(db.reviewReceipts || []).filter(
        (r) => Date.parse(r.at) > +now - 86400000,
      ),
    ],
  };
  return { next, result: approvalReceipt(next, auth, operation) };
}
