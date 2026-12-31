import { DateTime } from "luxon";
import { forAgencyOnly, localSlot } from "./planning.js";

export const moveLimit = 31;
export const canMove = (c, p) =>
  !!p?.id &&
  !p.remote &&
  !forAgencyOnly(c, p) &&
  ["Draft", "Changes requested", "Approved", "In review"].includes(p.status);

export function proposeMove(post, day) {
  return {
    id: post.id,
    revision: post.revision ?? 0,
    version: post.version,
    when: day
      ? day + "T" + (post.when?.slice(11, 16) || "09:00")
      : post.when || "",
  };
}

// Shift calendar days, not elapsed hours: preserve the wall clock even across DST.
export function shiftDay(when, days) {
  if (!when) return "";
  const date = DateTime.fromISO(when, { zone: "UTC" }).plus({ days });
  return date.isValid ? date.toFormat("yyyy-MM-dd'T'HH:mm") : "";
}

export function changedMoves(originals, rows) {
  // Keep display numbers stable when unchanged selections are omitted from the request.
  return rows.flatMap((row, i) =>
    (originals.get(row.id)?.when || "") === row.when
      ? []
      : [{ ...row, displayNumber: i + 1 }],
  );
}

function displayNumber(row, index) {
  const n = row?.displayNumber;
  return Number.isInteger(n) && n > 0 && n <= moveLimit ? n : index + 1;
}

function fail(message, status = 400) {
  throw Object.assign(Error(message), { status });
}

// Pure preflight, shared by the dialog, standalone mode and the server. No save
// or provider calls until every revision, proposed time and collision is checked.
export function moveDates(c, rows, now = Date.now()) {
  if (!Array.isArray(rows) || !rows.length || rows.length > moveLimit)
    fail("Choose 1–" + moveLimit + " posts to move.");
  const originals = new Map(c.posts.map((p) => [p.id, p]));
  const changes = new Map();
  for (const [i, row] of rows.entries()) {
    const post = originals.get(row?.id);
    const label = "Post " + displayNumber(row, i) + ": ";
    if (
      !canMove(c, post) ||
      row.revision !== (post.revision ?? 0) ||
      row.version !== post.version
    )
      fail(
        label + "this post changed or cannot be moved. Refresh the calendar.",
        409,
      );
    if (changes.has(post.id)) fail("Choose each post only once.");
    if (row.when === post.when)
      fail(label + "choose a different date or time.");
    const slot = localSlot(row.when, c.zone);
    if (!slot)
      fail(
        label + "choose a valid local time. Avoid skipped or repeated hours.",
      );
    if (slot.toMillis() <= now) fail(label + "choose a future time.");
    const next = {
      ...post,
      status: "Draft",
      when: row.when,
      revision: (post.revision ?? 0) + 1,
    };
    delete next.reviewRequestedAt;
    changes.set(post.id, next);
  }
  const occupied = c.posts.filter(
    (p) =>
      !changes.has(p.id) &&
      !["Failed", "Cancelled"].includes(p.status) &&
      (!forAgencyOnly(c, p) ||
        (p.status === "Scheduled" &&
          p.accounts?.some((id) => c.accounts.some((a) => a.id === id)))),
  );
  for (const [i, next] of Array.from(changes.values()).entries()) {
    if (
      occupied.some(
        (p) =>
          p.when === next.when &&
          (!p.accounts?.length ||
            !next.accounts?.length ||
            p.accounts.some((id) => next.accounts.includes(id))),
      )
    )
      fail(
        "Post " +
          displayNumber(rows[i], i) +
          ": another post already uses that time for the same account or has no account. Pick a different time.",
        409,
      );
    occupied.push(next);
  }
  return c.posts.map((p) => changes.get(p.id) ?? p);
}
