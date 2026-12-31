import { forAgencyOnly } from "./planning.js";
import { localAsset, movie, networkNames, ruleFor } from "./network-rules.js";

// Only standalone files embed uploads. Explicitly accept the three raster
// formats written by portable.readPhoto, not arbitrary data: payloads.
export function pickerMedia(c, embedded = false) {
  const library = (c.library || []).filter(
    (src) =>
      typeof src === "string" &&
      (localAsset(src) ||
        (embedded && /^data:image\/(jpeg|png|webp);base64,/.test(src)) ||
        (c.demo && c.localDemo && src.startsWith("blob:"))),
  );
  if (c.demo)
    for (const src of c.posts.flatMap((p) => p.media || [])) {
      if (/^\/bakery\/\d+\.webp$/.test(src)) library.push(src);
    }
  return [...new Set(library)];
}

// Selection is not permission to mutate. Confirm against the exact schedule,
// including the slot the operator intended to replace.
export function currentSchedule(c, p) {
  if (
    !p?.id ||
    p.status !== "Scheduled" ||
    !Array.isArray(p.media) ||
    !Array.isArray(p.accounts) ||
    c.calendarCheck ||
    (c.matchState && c.matchState !== "confirmed") ||
    forAgencyOnly(c, p) ||
    p.localReview
  )
    return false;
  const matches = c.posts.filter((row) => row.id === p.id);
  if (matches.length !== 1) return false;
  const [old] = matches;
  return (
    !forAgencyOnly(c, old) &&
    !old.localReview &&
    [
      "status",
      "when",
      "version",
      "revision",
      "remote",
      "caption",
      "edition",
      "editionPlatform",
    ].every((k) => old[k] === p[k]) &&
    ["media", "accounts"].every(
      (k) =>
        Array.isArray(old[k]) &&
        old[k].length === p[k].length &&
        old[k].every((s, i) => s === p[k][i]),
    )
  );
}

export function imageList(media, index, src) {
  if (!Number.isInteger(index) || index < -1 || index >= media.length || !src)
    throw Error("Choose an attachment to change.");
  if (media.includes(src)) throw Error("This file is already attached.");
  if (index === -1 && media.length >= 10)
    throw Error("Use up to 10 attachments.");
  const next = [...media];
  if (index === -1) next.push(src);
  else next[index] = src;
  return next;
}

export function imageLimit(c, p, media) {
  if (media.some(movie))
    return "Replace the video instead. Photos and videos can’t be combined.";
  for (const platform of networkNames(c, p)) {
    const rule = ruleFor(platform);
    if (rule && media.length > rule.photos)
      return rule.photos
        ? rule.name +
            " allows up to " +
            rule.photos +
            (rule.photos === 1
              ? " image. Choose Change image instead."
              : " images. Replace an image instead.")
        : rule.name + " requires video, not images.";
  }
  return "";
}
export function scheduledImages(c, p, change) {
  if (!currentSchedule(c, p))
    throw Error("The scheduled post changed. Reopen it.");
  const { index, src } = change || {};
  if (
    typeof src !== "string" ||
    movie(src) ||
    !(localAsset(src) || (c.demo && /^\/bakery\/\d+\.webp$/.test(src)))
  )
    throw Error("Choose a photo uploaded to this client.");
  if (
    !p.accounts.length ||
    p.accounts.some((id) => {
      const account = c.accounts.filter((a) => a.id === id);
      return (
        account.length !== 1 ||
        !ruleFor(account[0].platform) ||
        !account[0].profileId ||
        !c.profiles?.includes(account[0].profileId)
      );
    })
  )
    throw Error("Check the scheduled post’s destinations first.");
  const next = imageList(p.media, index, src);
  const issue = imageLimit(c, p, next);
  if (issue) throw Error(issue);
  return next;
}
