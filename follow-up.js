import { createHash, createHmac, randomUUID } from "node:crypto";
import { approvalWork } from "./approval-center.js";
import { needsUpdate } from "./reviewer.js";
import {
  followUpHours,
  needsFollowUp,
  reviewTime,
} from "./client/approvals.js";
import { localNow, localSlot, hasPlaceholder } from "./client/planning.js";
import { approvedGap } from "./client/summary.js";
import { captionMax } from "./client/post-tools.js";
import { normalized } from "./client/brand.js";

const types = ["overdue", "changes", "approved"];
const opaque = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
function check(condition, status = 409) {
  if (!condition)
    throw Object.assign(
      Error("This follow-up changed. Check the saved queue again."),
      { status },
    );
}
// Not an authorization token. Local password-only servers can have a
// different session key after a restart. Persist only the work fingerprint.
function fingerprint(parts) {
  return createHash("sha256")
    .update(JSON.stringify(["SDM daily work v1", parts]))
    .digest("hex");
}
function seal(key, domain, parts) {
  return createHmac("sha256", key)
    .update(JSON.stringify(["SDM follow-up v1", domain, parts]))
    .digest("hex");
}
function handoff(c, p, now, classify, configured) {
  const reasons = [];
  if (p.dispatch) reasons.push("Waiting for Zernio to confirm");
  const gap = approvedGap(c, p, +now, true);
  if (gap) reasons.push(gap);
  if (
    !normalized(p.caption) ||
    p.caption.length > captionMax ||
    hasPlaceholder(normalized(p.caption))
  )
    reasons.push("Check wording");
  if (
    p.media.length > 10 ||
    p.media.some((src) => classify(c, src) !== "eligible")
  )
    reasons.push("Verify attachments");
  if (!configured) reasons.push("Check agency connection");
  return reasons;
}
// This text never includes a grant, internal workspace suffix, feedback or post content.
function reminder(c, row) {
  const name = c.name.trim().normalize("NFKC");
  const greeting =
    name.length <= 75 && /^[\p{L}\p{N} '&’,-]+$/u.test(name)
      ? "Hi " + name + " team,"
      : "Hi team,";
  const total = row.waiting === 1 ? "1 post is" : row.waiting + " posts are";
  return (
    greeting +
    " " +
    total +
    " awaiting your review. " +
    row.overdue +
    " " +
    (row.overdue === 1 ? "has" : "have") +
    " been waiting at least " +
    followUpHours +
    " hours. Please approve or request changes for each post. Approval doesn’t publish anything. Thank you!"
  );
}
function line(c, p, kind, reasons) {
  return {
    caption: p.caption.length > 240 ? p.caption.slice(0, 240) + "…" : p.caption,
    when: localSlot(p.when, c.zone) ? p.when : "",
    ...(kind === "changes"
      ? { note: p.note?.trim() || "" }
      : kind === "approved"
        ? { reasons }
        : { requested: reviewTime(p) }),
  };
}
function work(db, auth, now, ref) {
  const { entries, classify } = approvalWork(db, auth, now, ref);
  const markers = new Map(
    (db.followChecks || []).map((m) => [m.ref + ":" + m.kind, m]),
  );
  const rows = [],
    paused = [];
  let refreshAt = Infinity;
  for (const { c, row, access, pendingPosts, visible, assignment } of entries) {
    if (row.paused) {
      paused.push({ name: row.name, ref: row.ref, reason: row.reason });
      continue;
    }
    const clock = localNow(c, now),
      day = clock.toISODate();
    // Some zones repeat midnight. Use the first instant of the new day.
    const midnight = clock.plus({ days: 1 }).startOf("day");
    let deadline = Math.min(
      ...midnight.getPossibleOffsets().map((t) => t.toMillis()),
    );
    function boundary(stamp) {
      if (stamp > +now) deadline = Math.min(deadline, stamp);
    }
    boundary(access.editor);
    boundary(access.reviewer);
    for (const post of pendingPosts) {
      boundary(reviewTime(post));
      boundary(reviewTime(post) + followUpHours * 3600000);
    }
    const corrections = pendingPosts.map((p) => needsUpdate(c, p));
    const blocked = corrections.filter(Boolean).length;
    const tasks = [];
    for (const kind of types) {
      if (!row[kind]) continue;
      const reminderTask = kind === "overdue",
        scheduling = kind === "approved";
      const posts = reminderTask
        ? pendingPosts
            .filter((p) => needsFollowUp(p, +now))
            .sort((a, b) => reviewTime(a) - reviewTime(b))
        : visible.filter(
            (p) => p.status === (scheduling ? "Approved" : "Changes requested"),
          );
      if (scheduling)
        for (const p of posts) boundary(+localSlot(p.when, c.zone) - 60000);
      const reasons = scheduling
        ? posts.map((p) => handoff(c, p, now, classify, auth.configured))
        : [];
      const marker = markers.get(row.ref + ":" + kind);
      // Durable progress follows the actual work, even across sign-ins.
      // Unrelated drafts don't erase a check. A changed pending queue does.
      const digest = fingerprint([
        row.ref,
        row.name,
        kind,
        day,
        c.zone,
        c.workspace,
        c.profiles,
        assignment,
        c.matchState,
        posts,
        reminderTask
          ? [pendingPosts, corrections, c.reviewerLink, access.reviewer]
          : null,
        scheduling ? [c.accounts, c.avoidPhrases, reasons] : null,
      ]);
      const checked = marker?.digest === digest && marker.checked === true;
      // A separate session-bound comparison includes the last transition
      // (including undo) and the whole current workspace authorization.
      const revision = seal(auth.key, "action", [
        auth.session,
        row.context,
        digest,
        marker?.version,
        checked,
      ]);
      const task = {
        kind,
        revision,
        checked,
        count: posts.length,
        ...(reminderTask
          ? {
              oldest: row.oldest,
              waiting: row.waiting,
              reviewer: !!access.reviewer,
              blocked,
            }
          : {}),
        ...(scheduling
          ? { flagged: reasons.filter((r) => r.length).length }
          : {}),
      };
      tasks.push({
        task,
        digest,
        detail: () => ({
          ref: row.ref,
          name: row.name,
          day,
          zone: c.zone,
          task,
          items: posts.map((p, i) => ({
            ...line(c, p, kind, reasons[i]),
            ...(reminderTask ? { needsUpdate: needsUpdate(c, p) } : {}),
          })),
          ...(reminderTask && !blocked ? { text: reminder(c, row) } : {}),
        }),
      });
    }
    refreshAt = Math.min(refreshAt, deadline);
    if (tasks.length)
      rows.push({
        ref: row.ref,
        name: row.name,
        day,
        zone: c.zone,
        tasks,
        deadline,
      });
  }
  return {
    rows,
    paused,
    refreshAt: Number.isFinite(refreshAt) ? refreshAt : null,
  };
}

export function followQueue(db, auth, now = new Date()) {
  const { rows, paused, refreshAt } = work(db, auth, now);
  return {
    rows: rows.map((r) => ({ ...r, tasks: r.tasks.map((t) => t.task) })),
    paused,
    checkedAt: +now,
    refreshAt,
  };
}
function current(db, auth, { ref, kind, revision }, now) {
  check(opaque(ref) && opaque(revision) && types.includes(kind), 400);
  const row = work(db, auth, now, ref).rows[0];
  const item = row?.tasks.find((t) => t.task.kind === kind);
  check(item && item.task.revision === revision);
  return item;
}
export function followDetail(db, auth, params, now = new Date()) {
  return current(db, auth, params, now).detail();
}
export function checkFollow(db, auth, input, now = new Date()) {
  const { ref, kind, checked } = input || {};
  check(
    typeof checked === "boolean" &&
      Object.keys(input).length === 4 &&
      ["ref", "kind", "checked", "revision"].every((k) =>
        Object.hasOwn(input, k),
      ),
    400,
  );
  const { task, digest } = current(db, auth, input, now);
  check(checked !== task.checked);
  const marker = { ref, kind, digest, checked, version: randomUUID() };
  const followChecks = [
    marker,
    ...(db.followChecks || []).filter((m) => m.ref !== ref || m.kind !== kind),
  ];
  return {
    next: { ...db, followChecks },
    result: { ref, kind, checked, revision: task.revision },
  };
}
