import { requireOk as check } from "./providers.js";
import { forAgencyOnly, reviewIssue } from "./client/planning.js";
import { captionIssue } from "./client/brand.js";
import { editionIssue } from "./client/network-rules.js";

export function accessFor(c, token, now = Date.now()) {
  if (!token || c.agencyOnly) return;
  if (c.reviewerLink?.token === token && c.reviewerLink.expires > now)
    return "reviewer";
  if (c.link?.token === token && c.link.expires > now) return "editor";
}

export const pending = (c, post) =>
  post?.status === "In review" && !forAgencyOnly(c, post);

export const needsUpdate = (c, post) =>
  !!(
    editionIssue(c, post) ||
    captionIssue(c, post.caption) ||
    (post.monthlyPlan && reviewIssue(c, post))
  );

// Do not derive this view by subtracting private fields from an agency response.
export function reviewerView(c) {
  return {
    id: c.id,
    name: c.name,
    zone: c.zone,
    expires: c.reviewerLink.expires,
    posts: c.posts
      .filter((p) => pending(c, p))
      .map((p) => ({
        id: p.id,
        revision: p.revision ?? 0,
        version: p.version,
        caption: p.caption,
        media: p.media || [],
        when: p.when,
        needsUpdate: needsUpdate(c, p),
        channels: (p.accounts || []).map((id) => {
          const a = c.accounts.find((a) => a.id === id);
          return a
            ? { platform: a.platform, displayName: a.displayName }
            : { displayName: "Account unavailable" };
        }),
      }))
      .sort((a, b) => (a.when || "z").localeCompare(b.when || "z")),
  };
}

export function reviewDecision(c, action, input) {
  check(
    ["approve", "revise"].includes(action),
    "Reviewers may only approve or request changes.",
    403,
  );
  check(
    input &&
      typeof input.id === "string" &&
      input.id &&
      Object.keys(input).every(
        (k) =>
          ["id", "revision", "version"].includes(k) ||
          (action === "revise" && k === "note"),
      ),
    "Reviewers cannot edit posts.",
    403,
  );
  const old = c.posts.find((p) => p.id === input.id);
  check(
    pending(c, old) &&
      c.posts.filter((p) => p.id === input.id).length === 1 &&
      input.revision === (old.revision ?? 0) &&
      input.version === old.version,
    "This post changed or left review. Refresh to see the current queue.",
    409,
  );
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (action === "revise")
    check(
      note && note.length <= 1500,
      "Tell the team what to change in 1–1,500 characters.",
    );
  else
    check(
      !needsUpdate(c, old),
      "The agency needs to update this post. Request changes instead.",
    );
  // A decision never submits content, talks to a provider or schedules a post.
  old.status = action === "approve" ? "Approved" : "Changes requested";
  if (old.remote) old.localReview = true;
  old.note = note;
  old.revision = (old.revision ?? 0) + 1;
  delete old.reviewRequestedAt;
}
