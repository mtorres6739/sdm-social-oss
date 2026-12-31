import { forAgencyOnly, localSlot, hasPlaceholder } from "./planning.js";
import { identity, sameContent } from "./editions.js";
import { ruleFor, networkNames, familyIssues } from "./network-rules.js";
import { captionMax } from "./post-tools.js";

// A live post is reference material only. Never split it, assign an
// edition ID to it, rewrite destinations, or carry its booking into drafts.
export function referencePost(c, p) {
  if (
    !p?.id ||
    !["Scheduled", "Published"].includes(p.status) ||
    p.localReview ||
    !Array.isArray(p.accounts) ||
    !p.accounts.length ||
    !Array.isArray(p.media) ||
    c.calendarCheck ||
    forAgencyOnly(c, p) ||
    (c.matchState && c.matchState !== "confirmed")
  )
    return false;
  const matches = c.posts.filter((x) => x.id === p.id);
  if (matches.length !== 1) return false;
  const [old] = matches;
  return (
    !forAgencyOnly(c, old) &&
    !old.localReview &&
    sameContent(p, old) &&
    [
      "edition",
      "editionPlatform",
      "remote",
      "version",
      "status",
      "revision",
    ].every((k) => old[k] === p[k]) &&
    p.accounts.every((id) => {
      const dest = c.accounts.filter((a) => a.id === id);
      return dest.length === 1 && ruleFor(dest[0].platform);
    })
  );
}
export function networkPeers(c, p) {
  return c.posts.filter(
    (other) =>
      other.id === p.id ||
      (!other.agencyOnly &&
        (p.edition ? other.edition === p.edition : other.sourcePost === p.id)),
  );
}
export function referenceEvidence(c, p) {
  return networkPeers(c, p).map((row) => ({
    ...identity(row),
    caption: row.caption,
    when: row.when || "",
    media: row.media || [],
    accounts: row.accounts,
    edition: row.edition,
    editionPlatform: row.editionPlatform,
    sourcePost: row.sourcePost,
    platforms: networkNames(c, row),
  }));
}
export function extensionChecks(c, p, rows) {
  const refs = networkPeers(c, p)
    .filter((r) => r.edition)
    .map((r) => ({
      caption: r.caption,
      platform: r.editionPlatform,
      media: r.media || [],
    }));
  return familyIssues(
    c,
    [...rows, ...refs],
    p.edition ? p.sourcePost : p.id,
  ).slice(0, rows.length);
}
// Only an explicitly confirmed removal detaches this reference. Do not
// equate a missing import, lost reply or ownership hold with deletion.
export function afterDeletion(c, old) {
  if (
    !old?.id ||
    c.posts.filter((r) => r.id === old.id).length !== 1 ||
    !c.posts.includes(old)
  )
    throw Object.assign(Error("Reopen the original post."), { status: 409 });
  return c.posts
    .filter((r) => r !== old)
    .map((row) => {
      if (row.sourcePost !== old.id || row.agencyOnly) return row;
      const { sourcePost, ...independent } = row;
      return independent;
    });
}
export function saveAdditions(c, input, uuid) {
  const check = (
    valid,
    message = "Post or destinations changed. Reopen the post.",
    status = 409,
  ) => {
    if (!valid) throw Object.assign(Error(message), { status });
  };
  const { source, evidence, rows } = input;
  const p = c.posts.find((r) => r.id === source?.id);
  check(
    referencePost(c, p) &&
      JSON.stringify(referenceEvidence(c, p)) === JSON.stringify(evidence),
  );
  const peers = networkPeers(c, p);
  check(
    peers.every(
      (r) =>
        !forAgencyOnly(c, r) &&
        c.posts.filter((o) => o.id === r.id).length === 1,
    ),
  );
  const used = new Set();
  for (const r of peers) {
    const names = networkNames(c, r);
    check(
      r.accounts?.length &&
        r.accounts.every(
          (id) =>
            c.accounts.filter((a) => a.id === id && ruleFor(a.platform))
              .length === 1,
        ),
    );
    if (r.edition) check(names.length === 1 && names[0] === r.editionPlatform);
    for (const name of names) {
      check(!used.has(name));
      used.add(name);
    }
  }
  check(Array.isArray(rows) && rows.length && rows.length <= 10);
  const families = new Set(peers.map((r) => r.edition).filter(Boolean));
  check(families.size <= 1);
  const edition = [...families][0] || uuid();
  check(
    c.posts
      .filter((r) => r.edition === edition)
      .every((r) => peers.includes(r)),
  );
  const drafts = rows.map((row) => {
    const { platform, caption, media, accounts, when } = row || {};
    check(!row?.id && ruleFor(platform) && !used.has(platform));
    used.add(platform);
    check(
      Array.isArray(accounts) &&
        accounts.length &&
        accounts.length === new Set(accounts).size &&
        accounts.every((id) => {
          const matches = c.accounts.filter((a) => a.id === id),
            a = matches[0];
          return (
            matches.length === 1 &&
            a.status === "connected" &&
            a.platform === platform &&
            (c.demo || (!!a.profileId && c.profiles?.includes(a.profileId)))
          );
        }),
    );
    check(
      typeof caption === "string" &&
        caption.trim() &&
        caption.length <= captionMax &&
        !hasPlaceholder(caption) &&
        Array.isArray(media) &&
        media.length <= 10 &&
        media.every((s) => typeof s === "string" && s) &&
        typeof when === "string" &&
        (!when || localSlot(when, c.zone)),
      "Finish the platform draft.",
      400,
    );
    return {
      id: uuid(),
      revision: 1,
      status: "Draft",
      edition,
      editionPlatform: platform,
      ...(!p.edition
        ? { sourcePost: p.id }
        : p.sourcePost
          ? { sourcePost: p.sourcePost }
          : {}),
      accounts,
      caption,
      media,
      when,
    };
  });
  for (const issues of extensionChecks(c, p, rows))
    check(!issues.length, issues[0], 400);
  return [...drafts, ...c.posts];
}
