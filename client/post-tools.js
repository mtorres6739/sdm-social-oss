import { forAgencyOnly } from "./planning.js";
import { movie } from "./network-rules.js";

// Imported CDN links may be signed and have no extension. Inspect without
// rewriting the URL. This check alone never grants permission to render it.
export function photoLink(src) {
  if (
    typeof src !== "string" ||
    !/^https:\/\//i.test(src) ||
    /[\\\s\u0000-\u001f\u007f]/.test(src) ||
    movie(src)
  )
    return false;
  try {
    const url = new URL(src);
    return (
      !url.username &&
      !url.password &&
      !url.port &&
      /\.[a-z][a-z0-9-]*$/i.test(url.hostname) &&
      !/\.(?:localhost|local|internal)$/i.test(url.hostname)
    );
  } catch {
    return false;
  }
}

// The same imported photo already displayed on the agency's post list can
// be shown in read-only details. Never infer this from the busy/readOnly UI
// flag and never use it for editing, attachment verification or publishing.
export function savedPhotoDetails(c, p, meta, portable) {
  if (
    !c ||
    !p?.id ||
    meta?.agency !== true ||
    meta.preview !== false ||
    meta.reviewer ||
    portable ||
    c.demo ||
    c.calendarCheck ||
    !["Scheduled", "Published"].includes(p.status) ||
    p.remote !== true ||
    p.localReview ||
    forAgencyOnly(c, p) ||
    !Array.isArray(p.media) ||
    !p.media.some(photoLink)
  )
    return false;
  const matches = c.posts.filter((row) => row.id === p.id);
  if (matches.length !== 1) return false;
  const [saved] = matches;
  return (
    !saved.localReview &&
    !forAgencyOnly(c, saved) &&
    ["remote", "status", "revision", "version", "when", "caption"].every(
      (k) => saved[k] === p[k],
    ) &&
    ["accounts", "media"].every(
      (k) =>
        Array.isArray(saved[k]) &&
        saved[k].length === p[k].length &&
        saved[k].every((entry, i) => entry === p[k][i]),
    )
  );
}

// Writing guidance, not a publishing contract. Account tiers, URL weighting,
// media and provider-specific rules can all change the final limit.
export const captionTargets = {
  instagram: 2200,
  linkedin: 3000,
  twitter: 280,
  threads: 500,
  googlebusiness: 1500,
  pinterest: 500,
  bluesky: 300,
};
export const captionLength = (text) => Array.from(text || "").length;
export const captionMax = 15000;
export const captionLengthIssue =
  "Shorten the caption to fit the 15,000-unit limit. Some emoji count twice.";

export function destinations(c, p) {
  const groups = new Map();
  for (const account of c.accounts) {
    if (!p.accounts.includes(account.id)) continue;
    const key = account.platform;
    if (!groups.has(key)) groups.set(key, { platform: key, accounts: [] });
    groups.get(key).accounts.push(account);
  }
  return Array.from(groups.values());
}

// A copy is a new, unplanned post. Never carry provider identity, approval,
// review metadata or a live schedule into a duplicate. Linked versions instead
// retain source identity and are handled by editions.js.
export function copyDraft(c, p) {
  if (forAgencyOnly(c, p)) throw Error("Archive posts cannot be copied.");
  return {
    caption: p.caption,
    media: [...p.media],
    when: "",
    status: "Draft",
    accounts: [
      ...new Set(
        p.accounts.filter((id) =>
          c.accounts.some((a) => a.id === id && a.status === "connected"),
        ),
      ),
    ],
  };
}

export function moveMedia(media, index, step) {
  const next = [...media];
  if (
    index >= 0 &&
    index < next.length &&
    index + step >= 0 &&
    index + step < next.length
  )
    next.splice(index + step, 0, next.splice(index, 1)[0]);
  return next;
}
