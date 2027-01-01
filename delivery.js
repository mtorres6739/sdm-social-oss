import { createHash, randomUUID } from "node:crypto";
import { normalized } from "./client/brand.js";
import { fromRemote } from "./providers.js";

// One approved post must reach Zernio at most once. SDM saves a claim before
// the first provider request and keeps it until the outcome is proven. Every
// attempt for a post carries the same reference, whatever was edited between
// attempts, so Zernio can be asked whether the post already arrived.
export const recheckAfter = 5 * 60000;
// Zernio has seen this key but shows no post. Whatever used it must be long
// gone before a new key may be tried.
const spentAfter = 60 * 60000;
export const waitFor = (dispatch) =>
  dispatch.spent ? spentAfter : recheckAfter;
// If Zernio can never be asked again, the local copy must not stay forever.
export const abandonAfter = 24 * 3600000;
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const deliveryRef = (c, p) => "sdm-" + digest([c.id, p.id]).slice(0, 40);
// For 24 hours Zernio accepts one request per key. Edited attempts reuse the
// key, so if an abandoned request finishes late, Zernio refuses whichever
// comes second. Move on to a new key only once the old one is spent.
export const deliveryKey = (ref, p) => ref + "-" + (p.sends || 0);

const fail = (message, status = 409) => {
  throw Object.assign(new Error(message), { status });
};
export const waiting = "Waiting for Zernio to confirm the last attempt.";

// Any request that names a claimed post, alone or in a batch, must stop.
export function guardClaims(c, action, input, now = Date.now()) {
  if (action === "check-delivery") return;
  const ids = new Set(
    [
      input?.id,
      input?.source?.id,
      ...(Array.isArray(input?.rows) ? input.rows.map((r) => r?.id) : []),
    ].filter(Boolean),
  );
  for (const p of c.posts)
    if (
      p.dispatch &&
      ids.has(p.id) &&
      // Deleting the local copy sends nothing. Allow it once Zernio is known
      // to hold the post, or after a day without any answer.
      !(
        action === "delete" &&
        (p.dispatch.found || now - p.dispatch.at > abandonAfter)
      )
    )
      fail(
        "This post may already be scheduled in Zernio. Check Zernio before changing it.",
      );
}

// A duplicate has its own reference, so compare what would be published.
export function guardTwins(c, p) {
  const same = (q) =>
    q !== p &&
    q.id !== p.id &&
    !q.agencyOnly &&
    typeof q.caption === "string" &&
    normalized(q.caption) === normalized(p.caption) &&
    q.accounts?.some((id) => p.accounts.includes(id));
  for (const q of c.posts) {
    if (!same(q)) continue;
    if (q.dispatch)
      fail(
        "Another copy of this post is waiting for Zernio to confirm. Check that one first.",
      );
    if (["Scheduled", "Publishing"].includes(q.status) && q.when === p.when)
      fail("The same post is already scheduled for this account and time.");
  }
}

// Who owned the destinations when the approval was used.
const owners = (c, p) =>
  p.accounts.map((id) => {
    const a = c.accounts.find((row) => row.id === id);
    return [id, a?.profileId, a?.platform];
  });
export function claim(c, p, now = Date.now()) {
  const ref = deliveryRef(c, p);
  const dispatch = {
    ref,
    key: deliveryKey(ref, p),
    attempt: randomUUID(),
    at: now,
    owners: owners(c, p),
  };
  return {
    dispatch,
    posts: c.posts.map((row) => (row === p ? { ...p, dispatch } : row)),
  };
}

const states = {
  scheduled: "Scheduled",
  publishing: "Publishing",
  published: "Published",
  partial: "Partial",
  failed: "Failed",
};
// Give the post back. A sync leaves held posts alone, so an approval whose
// account moved to another profile in the meantime ends here instead.
function release(c, { dispatch, ...post }, spent) {
  if (spent) post.sends = (post.sends || 0) + 1;
  if (
    !dispatch.owners ||
    JSON.stringify(owners(c, post)) === JSON.stringify(dispatch.owners)
  )
    return post;
  const { reviewRequestedAt, ...draft } = post;
  return {
    ...draft,
    status: "Draft",
    accounts: [],
    revision: (post.revision || 0) + 1,
  };
}
function replace(c, p, next) {
  const posts = c.posts
    // A sync may have imported the same Zernio post in the meantime.
    .filter((row) => row === p || row.id !== next.id)
    .map((row) => (row === p ? next : row));
  return next.id === p.id
    ? posts
    : posts.map((row) =>
        row.sourcePost === p.id && !row.agencyOnly
          ? { ...row, sourcePost: next.id }
          : row,
      );
}
// Keep the links between versions only while the destination is unchanged.
function links(p, accounts) {
  const same = JSON.stringify(accounts) === JSON.stringify(p.accounts);
  return same
    ? Object.fromEntries(
        ["edition", "editionPlatform", "sourcePost"]
          .filter((k) => p[k])
          .map((k) => [k, p[k]]),
      )
    : {};
}

// Zernio's record wins over the local copy, which may have been edited since.
export function adopt(c, p, row) {
  const [found] =
    row?.platforms?.length &&
    row.platforms.every((a) => c.profiles.includes(a.profileId))
      ? fromRemote(c, [row])
      : [];
  if (
    !found ||
    found.agencyOnly ||
    !found.accounts.every((id) => c.accounts.some((a) => a.id === id))
  )
    return null;
  return {
    ...found,
    ...links(p, found.accounts),
    revision: (p.revision || 0) + 1,
  };
}
const differs = (p, q) =>
  p.caption !== q.caption ||
  p.when !== q.when ||
  JSON.stringify(p.accounts) !== JSON.stringify(q.accounts);

// Apply one proven or unproven outcome to the latest saved workspace.
export function settle(c, id, attempt, outcome) {
  const matches = (c?.posts || []).filter(
    (row) => row.id === id && row.dispatch?.attempt === attempt,
  );
  if (matches.length !== 1)
    return {
      status: 409,
      message: "This post changed while it was being sent. Sync to check it.",
    };
  const [p] = matches;
  const put = (next) => c.posts.map((row) => (row === p ? next : row));
  const { kind, row, message } = outcome;
  if (kind === "sent") {
    const other = c.posts.find((x) => x !== p && x.id === row.id);
    if (other && row.externalId !== p.dispatch.ref)
      return {
        status: 409,
        posts: put(release(c, p)),
        message:
          "The provider returned an existing post ID. Check Zernio and sync before retrying.",
      };
    const { dispatch, reviewRequestedAt, sends, ...post } = p;
    const next = {
      ...post,
      remote: true,
      localReview: false,
      id: row.id,
      version: row.updatedAt,
      status: states[row.status] || "Scheduled",
      revision: (p.revision || 0) + 1,
    };
    const posts = replace(c, p, next);
    return { posts: [next, ...posts.filter((x) => x !== next)] };
  }
  if (kind === "found") {
    const next = adopt(c, p, row);
    if (!next)
      return {
        status: 409,
        posts: put({ ...p, dispatch: { ...p.dispatch, found: true } }),
        message:
          "Zernio already has this post, but its profile or account changed. Sync to see it, then delete this copy.",
      };
    return {
      posts: replace(c, p, next),
      notice:
        "Zernio already had this post. SDM linked it instead of sending it again." +
        (differs(p, next)
          ? " Its text, time or account differs from your latest version, so check it."
          : "") +
        (outcome.copies > 1
          ? " Zernio has " +
            outcome.copies +
            " copies. Remove the extra ones there."
          : ""),
    };
  }
  if (kind === "unsent" || kind === "absent") {
    const free = release(c, p, outcome.spent || p.dispatch.spent);
    const text =
      message +
      (free.status === "Draft"
        ? " Its account changed, so choose one and approve it again."
        : "");
    return {
      status: kind === "absent" ? 200 : outcome.status || 502,
      posts: put(free),
      message: text,
      notice: kind === "absent" ? text : undefined,
    };
  }
  return {
    status: outcome.status || 502,
    message,
    ...(outcome.spent
      ? { posts: put({ ...p, dispatch: { ...p.dispatch, spent: true } }) }
      : {}),
  };
}

// During a sync the full list answers the question without another request.
export function settleFromSync(old, fresh, rows) {
  const posts = [];
  for (const p of old.posts) {
    const hits = p.dispatch
      ? rows.filter((r) => r?.externalId === p.dispatch.ref)
      : [];
    const target = fresh.posts.find((q) => hits.some((r) => r.id === q.id));
    if (!target) {
      posts.push(p);
      continue;
    }
    Object.assign(target, links(p, target.accounts));
    for (const q of old.posts)
      if (q.sourcePost === p.id && !q.agencyOnly) q.sourcePost = target.id;
  }
  return posts;
}
