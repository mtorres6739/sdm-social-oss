import { createHash, createHmac, randomUUID } from "node:crypto";
import { approvalWork } from "./approval-center.js";
import {
  editorialPost,
  localNow,
  localSlot,
  hasPlaceholder,
} from "./client/planning.js";
import { captionIssue, normalized } from "./client/brand.js";
import { captionMax } from "./client/post-tools.js";
import { reportDay } from "./client/analytics.js";

const limit = 12,
  life = 600000;
const opaque = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const uuid = (x) => typeof x === "string" && /^[a-f0-9-]{36}$/.test(x);
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const seal = (auth, kind, value) =>
  createHmac("sha256", auth.key)
    .update(
      JSON.stringify(["SDM private timing v1", auth.session, kind, value]),
    )
    .digest("hex");
function check(
  ok,
  status = 409,
  message = "This plan changed. Refresh the scheduling center.",
) {
  if (!ok) throw Object.assign(Error(message), { status });
}
const exact = (obj, keys) =>
  obj &&
  typeof obj === "object" &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length &&
  keys.every((k) => Object.hasOwn(obj, k));
const boundary = (clock) =>
  Math.min(
    ...clock
      .plus({ days: 1 })
      .startOf("day")
      .getPossibleOffsets()
      .map((t) => +t),
  );

function overlaps(c, a, b) {
  // A missing or unrecognized account cannot establish disjoint bookings.
  const unknown = (ids) =>
    !Array.isArray(ids) ||
    !ids.length ||
    ids.some((id) => !c.accounts.some((x) => x.id === id));
  return unknown(a) || unknown(b) || a.some((id) => b.includes(id));
}
// A multi-profile booking may exist only in the agency archive, or
// under a different workspace. Account identity is negative evidence:
// suppress planning without attributing or disclosing another record.
function planningScope(db, auth, now, ref) {
  const env = approvalWork(db, auth, now, ref);
  const sources = new Map();
  for (const client of db.clients) {
    if (client.demo) continue;
    for (const post of client.posts) {
      if (post.status !== "Scheduled") continue;
      const ids = Array.isArray(post.accounts) ? [...post.accounts] : [];
      if (
        !ids.length ||
        ids.some((id) => typeof id !== "string" || !normalized(id))
      )
        ids.push(...client.accounts.map((a) => a.id));
      for (const id of ids) {
        if (!sources.has(id)) sources.set(id, new Set());
        sources.get(id).add(client);
      }
    }
  }
  env.crossBooking = (c) =>
    c.accounts.some((a) =>
      [...(sources.get(a.id) || [])].some((source) => source !== c),
    );
  return env;
}
// Reject broken or ambiguous saved envelopes before any roster, preview
// or execution path can use them as evidence of an unplanned approval.
function planIndex(db) {
  const index = new Map();
  for (const p of db.schedulingPlans || []) {
    if (!opaque(p?.ref)) continue;
    index.set(p.ref, index.has(p.ref) ? { duplicate: true } : p);
  }
  return index;
}
function wellFormed(p) {
  const { slots, operation } = p;
  return (
    uuid(operation) &&
    Array.isArray(slots) &&
    slots.length >= 1 &&
    slots.length <= limit &&
    slots.every(
      (s) =>
        exact(s, ["key", "when"]) &&
        opaque(s.key) &&
        typeof s.when === "string" &&
        reportDay(s.when),
    ) &&
    new Set(slots.map((s) => s.key)).size === slots.length &&
    (Object.hasOwn(p, "version")
      ? p.version === 2 &&
        opaque(p.scope) &&
        Array.isArray(p.evidence) &&
        p.evidence.length === slots.length &&
        p.evidence.every(opaque)
      : opaque(p.fingerprint))
  );
}
import { publishIssue } from "./client/network-rules.js";
function assess(env, entry, auth, now, previous) {
  const { row: base, c, choices, visible, health } = entry;
  const { ref, name } = base;
  if (base.paused)
    return { row: { ref, name, paused: true, reason: base.reason } };
  if (previous && !wellFormed(previous))
    return {
      row: { ref, name, paused: true, reason: "Check saved plan integrity" },
    };
  if (c.connectLink && !Number.isSafeInteger(c.connectLink.expires))
    return {
      row: { ref, name, paused: true, reason: "Check connection link" },
    };
  const approved = visible.filter((p) => p.status === "Approved");
  const clock = localNow(c, now),
    start = clock.toISODate();
  const last = clock.plus({ days: 29 }).toISODate();
  const channels = new Map(choices.map((a) => [a.id, a.label]));
  const captions = new Map(),
    bookings = new Map(),
    occupied = new Set(),
    scheduled = new Map();
  let deadline = boundary(clock),
    uncertain =
      health.upcoming === null || !!health.absent || env.crossBooking(c);
  const expiresAt = (t) => {
    if (t > +now) deadline = Math.min(deadline, t);
  };
  expiresAt(c.link?.expires);
  expiresAt(c.reviewerLink?.expires);
  expiresAt(c.connectLink?.expires);
  for (const p of visible) {
    if (editorialPost(p)) {
      const key = normalized(p.caption);
      if (key) captions.set(key, (captions.get(key) || 0) + 1);
    }
    if (["Failed", "Cancelled"].includes(p.status) || !p.when) continue;
    const slot = localSlot(p.when, c.zone);
    if (!slot) {
      const historical = reportDay(p.when) && p.when.slice(0, 10) < start;
      if (p.status === "Scheduled" || (!historical && p.status !== "Published"))
        uncertain = true;
      continue;
    }
    if (+slot <= +now) continue;
    const date = p.when.slice(0, 10);
    if (p.status === "Scheduled") {
      scheduled.set(date, (scheduled.get(date) || 0) + 1);
      expiresAt(+slot);
    }
    if (p.status === "Approved") expiresAt(+slot - 60000);
    occupied.add(date);
    const list = bookings.get(p.when) || [];
    list.push(p);
    bookings.set(p.when, list);
  }
  const conflict = (p, when) =>
    bookings
      .get(when)
      ?.some((q) => q !== p && overlaps(c, p.accounts, q.accounts)) || false;
  const candidates = approved.map((post) => {
    const { accounts, when, caption, media } = post;
    const reasons = [];
    const labels = accounts.map((id) => channels.get(id)).filter(Boolean);
    if (post.remote || post.localReview)
      reasons.push("Imported · inspect in Approvals");
    if (
      !Number.isSafeInteger(post.revision) ||
      post.revision < 0 ||
      !Number.isSafeInteger(post.revision + 1)
    )
      reasons.push("Check version");
    if (
      !normalized(caption) ||
      caption.length > captionMax ||
      hasPlaceholder(normalized(caption)) ||
      captionIssue(c, caption)
    )
      reasons.push("Check wording");
    if (
      !accounts.length ||
      labels.length !== accounts.length ||
      new Set(accounts).size !== accounts.length
    )
      reasons.push("Check destinations");
    const verifiedMedia =
      media.length <= 10 &&
      media.every((src) => env.classify(c, src) === "eligible");
    if (!verifiedMedia) reasons.push("Verify attachments");
    const policy = publishIssue(c, post);
    if (policy) reasons.push(policy);
    const slot = localSlot(when, c.zone);
    const later = !!slot && when.slice(0, 10) > last;
    const clash = conflict(post, when);
    const needsTime = !slot || +slot <= +now + 60000;
    return {
      post,
      verifiedMedia,
      item: {
        key: digest(["timing", ref, post.id]),
        caption,
        when: when || "",
        channels: labels,
        photos: media.length,
        repeat: captions.get(normalized(caption)) > 1,
        clash,
        needsTime,
        later,
        reasons,
        eligible: !uncertain && !later && !reasons.length,
      },
    };
  });
  const items = candidates
    .map((x) => x.item)
    .sort((a, b) => (a.when || "z").localeCompare(b.when || "z"));
  const fingerprint = digest([
    "private timing",
    ref,
    name,
    c.workspace,
    c.zone,
    health.assignment,
    c.matchState,
    c.profiles,
    c.accounts,
    c.posts,
    c.avoidPhrases,
    c.link,
    c.reviewerLink,
    c.connectLink,
    entry.access,
    env.postsSyncedAt,
    auth.configured,
    items.map((x) => [x.key, x.reasons, x.channels, x.repeat]),
  ]);
  // Shared authority is strict, even when only one proposal is retained.
  // Posts and bookings are checked independently below against fresh evidence.
  const authority = digest([
    "timing scope v2",
    ref,
    name,
    c.workspace,
    c.zone,
    health.assignment,
    c.matchState,
    c.profiles,
    c.accounts,
    c.avoidPhrases,
    c.guidelines,
    c.link,
    c.reviewerLink,
    c.connectLink,
    entry.access,
    c.connectLink?.expires > +now,
    auth.configured,
  ]);
  const ctx = {
    c,
    visible,
    postsSyncedAt: env.postsSyncedAt,
    authority,
    items,
    candidates,
    start,
    last,
    conflict,
    fingerprint,
    uncertain,
    now,
    occupied,
    previous,
    scheduled,
  };
  const saved = previous && !uncertain ? reconcile(ctx, previous) : null;
  if (saved)
    for (const item of saved)
      expiresAt(+localSlot(item.proposed, c.zone) - 60000);
  const retired = previous
    ? (previous.slots?.length || 0) - (saved?.length || 0)
    : 0;
  const state = previous
    ? saved
      ? retired
        ? "partial"
        : "current"
      : "stale"
    : "none";
  const count = (pred) => items.filter(pred).length;
  const row = {
    ref,
    name,
    zone: c.zone,
    approved: items.length,
    eligible: count((i) => i.eligible),
    flagged: count((i) => i.reasons.length),
    needsTime: count((i) => i.needsTime),
    conflicts: count((i) => i.clash),
    repeats: count((i) => i.repeat),
    later: count((i) => i.later),
    state,
    planned: saved?.length || 0,
    retired,
    upcoming: uncertain ? null : health.upcoming,
    uncertain,
    deadline,
  };
  row.context = seal(auth, "workspace", [
    base.context,
    fingerprint,
    previous || null,
    start,
    row,
    items,
  ]);
  return { ...ctx, row, saved };
}

function slotEvidence(ctx, operation, slot) {
  const candidate = ctx.candidates.find((x) => x.item.key === slot.key);
  if (!candidate) return null;
  const { post, item } = candidate;
  return digest([
    "timing entry v2",
    ctx.authority,
    operation,
    slot,
    post,
    item.channels,
    item.repeat,
  ]);
}
function planScope(ctx, plan) {
  return digest([
    "timing plan v2",
    ctx.authority,
    plan.operation,
    plan.slots,
    plan.evidence,
  ]);
}
function reconcile(ctx, plan) {
  const { slots, operation, evidence } = plan;
  try {
    // Phase 12e cannot attest to a single post independently. Never backfill
    // its missing evidence from the present-day copy of the approved post.
    if (!Object.hasOwn(plan, "version"))
      return plan.fingerprint === ctx.fingerprint &&
        !(ctx.c.connectLink?.expires <= +ctx.now)
        ? validate(ctx, slots)
        : null;
    if (plan.scope !== planScope(ctx, plan)) return null;
    const retained = slots.filter((slot, index) => {
      if (
        !opaque(evidence[index]) ||
        slotEvidence(ctx, operation, slot) !== evidence[index]
      )
        return false;
      try {
        validate(ctx, [slot]);
        return true;
      } catch (e) {
        if (!e.status) throw e;
        return false;
      }
    });
    // Recheck the set as a whole, rejecting ambiguous proposal pairs rather
    // than allowing the first in storage order to win.
    return retained.length ? validate(ctx, retained) : null;
  } catch (e) {
    if (!e.status) throw e;
    return null;
  }
}
function validate(ctx, slots) {
  check(
    Array.isArray(slots) && slots.length >= 1 && slots.length <= limit,
    400,
    "Choose 1–12 approved posts.",
  );
  const seen = new Set(),
    chosen = [];
  return slots.map((s) => {
    check(
      exact(s, ["key", "when"]) &&
        opaque(s.key) &&
        typeof s.when === "string" &&
        !seen.has(s.key),
      400,
      "Choose each post only once.",
    );
    seen.add(s.key);
    const candidate = ctx.candidates.find((x) => x.item.key === s.key);
    check(candidate?.item.eligible);
    const { post, item } = candidate;
    const number = ctx.items.indexOf(item) + 1;
    const slot = localSlot(s.when, ctx.c.zone);
    check(
      slot &&
        +slot > +ctx.now + 60000 &&
        s.when.slice(0, 10) >= ctx.start &&
        s.when.slice(0, 10) <= ctx.last,
      422,
      "Post " +
        number +
        ": choose a unique local time in the 30-day window, more than a minute ahead.",
    );
    // A plan is not an atomic move. Every individual handoff must be
    // possible without assuming another selected post has already moved.
    check(
      !ctx.conflict(post, s.when) &&
        !chosen.some(
          (x) =>
            x.when === s.when && overlaps(ctx.c, post.accounts, x.accounts),
        ),
      422,
      "Post " +
        number +
        ": another booking or proposal uses this time on a matching or unknown account.",
    );
    chosen.push({ when: s.when, accounts: post.accounts });
    return { ...item, proposed: s.when, media: post.media };
  });
}
function resolve(db, auth, ref, context, now) {
  check(opaque(ref) && opaque(context), 400);
  const env = planningScope(db, auth, now, ref);
  check(env.entries.length === 1);
  const ctx = assess(env, env.entries[0], auth, now, planIndex(db).get(ref));
  check(ctx.row.context === context);
  return ctx;
}
// Private working records for planning and execution. Never serialize them.
export { resolve as resolveTiming };
export function timingWork(db, auth, now) {
  const env = planningScope(db, auth, now);
  const plans = planIndex(db);
  return {
    entries: env.entries.map((e) =>
      assess(env, e, auth, now, plans.get(e.row.ref)),
    ),
    postsSyncedAt: env.postsSyncedAt,
  };
}
export function schedulingQueue(db, auth, now = new Date()) {
  const env = timingWork(db, auth, now);
  const rows = env.entries.map((e) => e.row);
  const rank = (r) =>
    r.paused
      ? 6
      : r.uncertain
        ? 5
        : r.state === "stale" || r.state === "partial"
          ? 0
          : r.eligible && r.upcoming === 0
            ? 1
            : r.conflicts || r.needsTime
              ? 2
              : r.approved
                ? 3
                : 4;
  rows.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      a.name.localeCompare(b.name) ||
      a.ref.localeCompare(b.ref),
  );
  return {
    rows,
    checkedAt: +now,
    postsSyncedAt: env.postsSyncedAt,
    configured: auth.configured,
  };
}
function calendar(ctx) {
  const { start, scheduled, occupied, c, now, uncertain } = ctx;
  const days = [];
  for (let d = 0; d < 30; d++) {
    const date = new Date(Date.parse(start) + 86400000 * d);
    const day = date.toISOString().slice(0, 10),
      weekday = date.getUTCDay();
    const slot = localSlot(day + "T09:00", c.zone);
    days.push({
      day,
      weekday,
      scheduled: scheduled.get(day) || 0,
      occupied: occupied.has(day),
      suggest:
        !uncertain &&
        d > 0 &&
        weekday > 0 &&
        weekday < 6 &&
        !occupied.has(day) &&
        !!slot &&
        +slot > +now + 60000,
    });
  }
  return days;
}
export function schedulingDetail(db, auth, ref, context, now = new Date()) {
  const ctx = resolve(db, auth, ref, context, now);
  return {
    row: ctx.row,
    days: calendar(ctx),
    items: ctx.items,
    saved: ctx.saved,
    configured: auth.configured,
    checkedAt: +now,
  };
}
function project(ctx, auth, slots, operation, expires) {
  const { ref, context, name, zone, state } = ctx.row;
  const items = validate(ctx, slots);
  const proof = { ref, context, slots, operation, expires };
  const summary = {
    name,
    zone,
    state,
    replacing: ctx.previous?.slots?.length || 0,
    removed:
      ctx.previous?.slots?.filter((s) => !slots.some((t) => t.key === s.key))
        .length || 0,
    configured: auth.configured,
    days: calendar(ctx),
    items,
  };
  return {
    ...proof,
    revision: seal(auth, "confirm", [proof, summary]),
    summary,
  };
}
export function schedulingPreview(
  db,
  auth,
  { ref, context, slots },
  now = new Date(),
) {
  const ctx = resolve(db, auth, ref, context, now);
  const items = validate(ctx, slots);
  const expires = Math.min(
    +now + life,
    ctx.row.deadline,
    ...items.map((i) => +localSlot(i.proposed, ctx.c.zone) - 60000),
  );
  return project(ctx, auth, slots, randomUUID(), expires);
}
export function schedulingReceipt(db, auth, operation) {
  check(uuid(operation), 400);
  const key = seal(auth, "receipt", operation);
  const receipt = db.timingReceipts?.find((r) => r.key === key);
  if (!receipt) return { saved: false, operation };
  const { ref, revision, count } = receipt;
  return { saved: true, operation, ref, revision, count };
}
export function saveScheduling(db, auth, input, now = new Date()) {
  check(
    exact(input, [
      "confirm",
      "ref",
      "context",
      "slots",
      "operation",
      "revision",
      "expires",
    ]) &&
      input.confirm === true &&
      uuid(input.operation) &&
      opaque(input.revision) &&
      Number.isSafeInteger(input.expires),
    400,
  );
  const { ref, context, slots, operation, revision, expires } = input;
  check(
    expires > +now &&
      expires <= +now + life &&
      !schedulingReceipt(db, auth, operation).saved,
  );
  const ctx = resolve(db, auth, ref, context, now);
  check(project(ctx, auth, slots, operation, expires).revision === revision);
  const plan = {
    ref,
    version: 2,
    operation,
    slots: slots.map((s) => ({ key: s.key, when: s.when })),
  };
  plan.evidence = plan.slots.map((s) => slotEvidence(ctx, operation, s));
  plan.scope = planScope(ctx, plan);
  const receipt = {
    key: seal(auth, "receipt", operation),
    ref,
    revision,
    count: slots.length,
    at: +now,
  };
  const next = {
    ...db,
    schedulingPlans: [
      plan,
      ...(db.schedulingPlans || []).filter((p) => p?.ref !== ref),
    ],
    timingReceipts: [
      receipt,
      ...(db.timingReceipts || []).filter((r) => r.at > +now - 86400000),
    ],
  };
  return { next, result: schedulingReceipt(next, auth, operation) };
}
export function timingHandoff(db, auth, ref, context, key, now = new Date()) {
  const ctx = resolve(db, auth, ref, context, now);
  check(ctx.row.approved > 0);
  if (!key) return { ref, context };
  const entry = ctx.saved?.find((i) => i.key === key);
  check(entry);
  const { post } = ctx.candidates.find((x) => x.item.key === key);
  return { ref, context, key, id: post.id, when: entry.proposed };
}
