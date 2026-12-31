// A saved-state preflight, never a provider request or a scheduling grant.
import { createHmac } from "node:crypto";
import { localSlot } from "./client/planning.js";
import { reportDay } from "./client/analytics.js";
import { timingWork, resolveTiming } from "./scheduling.js";

const lifetime = 5 * 60000;
const validKey = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
function check(ok, status = 409) {
  if (!ok)
    throw Object.assign(
      Error("Scheduling work changed. Check the work queue again."),
      { status },
    );
}

function work(ctx, item, configured) {
  const proposed = ctx.saved?.find((i) => i.key === item.key);
  const stale =
    !proposed && !!ctx.previous?.slots?.some((s) => s.key === item.key);
  const changed = !!proposed && proposed.proposed !== item.when;
  const target = proposed?.proposed || item.when;
  const slot = localSlot(target, ctx.c.zone);
  const reasons = [...item.reasons];
  if (!configured) reasons.push("Check agency connection");
  if (ctx.uncertain) reasons.push("Check calendar");
  if (stale) reasons.push("Recheck outdated plan");
  if (!changed) {
    if (item.needsTime)
      reasons.push(
        !item.when
          ? "Missing time"
          : !slot
            ? "Invalid local time"
            : "Time passed or too close",
      );
    if (item.clash) reasons.push("Booking conflict");
  }
  const kind = reasons.length
    ? "exception"
    : item.later
      ? "later"
      : changed
        ? "reapprove"
        : "ready";
  return {
    kind,
    key: item.key,
    when: slot ? target : "",
    at: slot ? +slot : null,
    changed,
    planned: !!proposed,
    stale,
    reasons,
    repeat: item.repeat,
  };
}

// Progress is a comparison of independent local-date counts, not a funnel.
// "Published" is the saved status by planned date, not a publication time.
function today(ctx) {
  const { start, visible, c, saved } = ctx;
  const counts = {
    planned:
      saved?.filter((s) => s.proposed.slice(0, 10) === start).length || 0,
    approved: 0,
    scheduled: ctx.scheduled.get(start) || 0,
    published: 0,
  };
  for (const p of visible) {
    if (
      !["Approved", "Published"].includes(p.status) ||
      typeof p.when !== "string" ||
      p.when.slice(0, 10) !== start ||
      !(p.status === "Published"
        ? reportDay(p.when)
        : localSlot(p.when, c.zone))
    )
      continue;
    if (p.status === "Approved") counts.approved++;
    else counts.published++;
  }
  return counts;
}
export function executionQueue(db, auth, now = new Date()) {
  const { entries, postsSyncedAt } = timingWork(db, auth, now);
  const rows = entries.map((ctx) => {
    if (ctx.row.paused) return ctx.row;
    const { ref, name, zone, deadline, context, upcoming, retired } = ctx.row;
    return {
      ref,
      name,
      zone,
      day: ctx.start,
      deadline,
      context,
      upcoming,
      retired,
      today: ctx.uncertain ? null : today(ctx),
      tasks: ctx.items.map((item, i) => ({
        ...work(ctx, item, auth.configured),
        number: i + 1,
      })),
    };
  });
  return { rows, postsSyncedAt, configured: auth.configured, checkedAt: +now };
}
function impact(ctx, key, configured) {
  const candidate = ctx.candidates.find((x) => x.item.key === key);
  check(candidate);
  const { item, post, verifiedMedia } = candidate;
  const task = work(ctx, item, configured);
  const actionable = ["ready", "reapprove"].includes(task.kind);
  const slot = localSlot(task.when, ctx.c.zone);
  const media =
    verifiedMedia && !post.remote && !post.localReview ? post.media : [];
  return {
    ...task,
    actionable,
    caption: post.caption,
    channels: item.channels,
    destinations: post.accounts.length,
    photos: post.media.length,
    media,
    proposed: task.when,
    // Keep the exact approved wall time for editor identity, including
    // historical repeated hours that can be replanned but not scheduled.
    when: post.when || "",
    invalidOriginal: !!post.when && !localSlot(post.when, ctx.c.zone),
    utc: slot?.toUTC().toISO() || null,
    offset: slot?.toFormat("ZZ") || null,
    otherPlans: ctx.row.planned - Number(task.planned),
    retired: ctx.row.retired,
    name: ctx.row.name,
    zone: ctx.c.zone,
    postsSyncedAt: ctx.postsSyncedAt,
    number: ctx.items.indexOf(item) + 1,
  };
}
function proof(auth, ctx, item, expires) {
  return createHmac("sha256", auth.key)
    .update(
      JSON.stringify([
        "SDM execution read v1",
        auth.session,
        ctx.row.context,
        item,
        expires,
      ]),
    )
    .digest("hex");
}
export function preflight(db, auth, ref, context, key, now = new Date()) {
  check(validKey(key), 400);
  const ctx = resolveTiming(db, auth, ref, context, now);
  const item = impact(ctx, key, auth.configured);
  const expires = Math.min(+now + lifetime, ctx.row.deadline);
  return {
    ref,
    context,
    item,
    checkedAt: +now,
    expires,
    proof: proof(auth, ctx, item, expires),
  };
}
export function executionHandoff(db, auth, ref, query, now = new Date()) {
  const { execution: context, item: key, proof: revision } = query;
  check(
    validKey(key) &&
      validKey(revision) &&
      typeof query.expires === "string" &&
      /^\d{13}$/.test(query.expires),
    400,
  );
  const expires = Number(query.expires);
  check(expires > +now && expires <= +now + lifetime);
  const ctx = resolveTiming(db, auth, ref, context, now);
  const item = impact(ctx, key, auth.configured);
  check(
    item.actionable &&
      expires <= ctx.row.deadline &&
      proof(auth, ctx, item, expires) === revision,
  );
  const { post } = ctx.candidates.find((x) => x.item.key === key);
  return {
    ref,
    context,
    key,
    id: post.id,
    when: item.proposed,
    proof: revision,
  };
}
