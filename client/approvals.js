// A malformed or ambiguous invitation must never fall through to an agency cookie.
export function workspaceAccess(hash) {
  const links = hash
    .replace(/^#/, "")
    .split("&")
    .filter((s) => /^(client|connect)=/.test(s));
  if (!links.length) return {};
  const match = links[0].match(/^(client|connect)=([a-z0-9]+)$/);
  return links.length === 1 && match
    ? { [match[1]]: match[2] }
    : { invalid: true };
}

import { savedTimestamp } from "./analytics.js";
export function reviewTime(post) {
  const stamp = savedTimestamp(post.reviewRequestedAt, "UTC");
  return stamp?.isValid ? stamp.toMillis() : NaN;
}
const hour = 3600000;
export const followUpHours = 48;
export const followUpFilter = "Waiting " + followUpHours + "h+";
export function needsFollowUp(post, now = Date.now()) {
  return (
    post.status === "In review" &&
    !post.agencyOnly &&
    now - reviewTime(post) >= followUpHours * hour
  );
}

// An imported or legacy review with no timestamp has an unknown age.
// Never substitute a planned publishing time for the submission time.
export function reviewAges(posts, now = Date.now()) {
  let count = 0,
    unknown = 0,
    due = 0,
    oldestHours = null;
  for (const post of posts) {
    if (post.status !== "In review" || post.agencyOnly) continue;
    count++;
    const time = reviewTime(post);
    if (!Number.isFinite(time) || time > now) {
      unknown++;
      continue;
    }
    const hours = Math.floor((now - time) / hour);
    if (hours >= followUpHours) due++;
    oldestHours = Math.max(oldestHours ?? 0, hours);
  }
  return { count, due, oldestHours, unknown };
}
export function ageLabel({ oldestHours: h, unknown, count }) {
  if (h === null) return "Request date unknown";
  const age =
    h < 1 ? "less than 1h" : h < 48 ? h + "h" : Math.floor(h / 24) + "d";
  return (
    (unknown
      ? "Oldest dated request: "
      : count > 1
        ? "Oldest request: "
        : "In review for ") +
    age +
    (unknown ? " · " + unknown + " undated" : "")
  );
}

export function shareUrl(link, origin, connect = false, now = Date.now()) {
  if (!link?.token || !(link.expires > now)) return "";
  return (
    origin + (connect ? "/connect#connect=" : "/approvals#client=") + link.token
  );
}

export function reminderText(c, origin, now = Date.now()) {
  const link = c.reviewerLink;
  const { count } = reviewAges(c.posts, now);
  const url = shareUrl(link, origin, false, now);
  if (!count || !url) return "";
  const expires = new Date(link.expires).toUTCString();
  return `Hi ${c.name} team, ${count === 1 ? "1 post is" : count + " posts are"} ready for your review. Please approve each post or request changes here:\n${url}\n\nThis private link expires ${expires}. Approval does not publish a post.`;
}
