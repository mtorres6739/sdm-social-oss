import { forAgencyOnly, localSlot, hasPlaceholder } from "./planning.js";
import { captionMax, destinations } from "./post-tools.js";
import {
  familyIssues,
  additionsFor,
  networkRules,
  ruleFor,
  networkNames,
} from "./network-rules.js";
const editable = ["Draft", "In review", "Changes requested", "Approved"];
export const canEdit = (p) => !p.id || editable.includes(p.status);
export const identity = (p) =>
  p?.id
    ? {
        id: p.id,
        revision: p.revision ?? 0,
        version: p.version,
        status: p.status,
      }
    : {};
export const sameContent = (a, b) =>
  ["caption", "when", "accounts", "media"].every(
    (k) =>
      JSON.stringify(a[k] ?? (k === "when" ? "" : [])) ===
      JSON.stringify(b[k] ?? (k === "when" ? "" : [])),
  );
const fields = (p) => ({
  ...identity(p),
  caption: p.caption,
  when: p.when || "",
  accounts: [...p.accounts],
  media: [...p.media],
});
export function startEditions(c, p) {
  const old = c.posts.find((q) => q.id === p.id);
  const groups = destinations(c, p);
  const main =
    old?.editionPlatform ||
    networkNames(c, old || p).find((k) =>
      groups.some((g) => g.platform === k),
    ) ||
    networkNames(c, p)[0] ||
    groups[0]?.platform;
  const first = groups.find((g) => g.platform === main);
  const rows = main
    ? [
        {
          ...fields(p),
          platform: main,
          accounts: p.accounts.filter((id) =>
            first?.accounts.some((a) => a.id === id),
          ),
        },
      ]
    : [];
  if (old?.edition)
    for (const other of c.posts) {
      if (
        other.id === old.id ||
        other.edition !== old.edition ||
        forAgencyOnly(c, other)
      )
        continue;
      rows.push({ ...fields(other), platform: other.editionPlatform });
    }
  for (const g of groups)
    if (!rows.some((r) => r.platform === g.platform))
      rows.push(
        blank(
          g.platform,
          g.accounts.map((a) => a.id),
        ),
      );
  return rows;
}
export const blank = (platform, accounts) => ({
  platform,
  accounts,
  when: "",
  caption: "",
  media: [],
});
function requireThat(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { status });
}
export function savedEditions(c, input, uuid) {
  const { rows, source } = input || {};
  const stale = "The platform versions changed. Reopen the post.";
  requireThat(
    !c.agencyOnly &&
      Array.isArray(rows) &&
      rows.length >= 2 &&
      rows.length <= Object.keys(networkRules).length,
    "Choose at least two networks.",
  );
  const prior = source?.id ? c.posts.find((p) => p.id === source.id) : null;
  requireThat(
    !source?.id ||
      (prior &&
        canEdit(prior) &&
        !forAgencyOnly(c, prior) &&
        source.revision === (prior.revision ?? 0) &&
        source.version === prior.version &&
        source.status === prior.status),
    stale,
    409,
  );
  requireThat(
    !additionsFor(c, prior).length,
    "Open an existing platform draft to add more networks.",
    409,
  );
  const family = prior?.edition
    ? c.posts.filter((p) => p.edition === prior.edition)
    : prior
      ? [prior]
      : [];
  requireThat(
    family.every(
      (old) =>
        !!old.id &&
        c.posts.filter((row) => row.id === old.id).length === 1 &&
        !forAgencyOnly(c, old) &&
        rows.filter((r) => r?.id === old.id).length === 1,
    ),
    stale,
    409,
  );
  const edition = prior?.edition || uuid(),
    networks = new Set();
  const staged = rows.map((row, i) => {
    const { id, accounts, media, platform, caption, when } = row || {};
    const old = id ? family.find((p) => p.id === id) : null;
    requireThat(
      !id ||
        (old &&
          (old.revision ?? 0) === row.revision &&
          old.version === row.version &&
          old.status === row.status &&
          (!old.editionPlatform || old.editionPlatform === platform)),
      stale,
      409,
    );
    requireThat(
      ruleFor(platform) && !networks.has(platform),
      "Choose each network once.",
    );
    networks.add(platform);
    if (old?.edition && !canEdit(old)) {
      requireThat(sameContent(old, row), stale, 409);
      return old;
    }
    const name = ruleFor(platform).name + ": ";
    requireThat(
      Array.isArray(accounts) &&
        accounts.length > 0 &&
        accounts.length === new Set(accounts).size &&
        accounts.every(
          (id) =>
            c.accounts.filter((a) => a.id === id).length === 1 &&
            c.accounts.some(
              (a) =>
                a.id === id &&
                a.platform === platform &&
                a.status === "connected",
            ),
        ),
      name + "Choose a connected account.",
    );
    requireThat(
      typeof caption === "string" &&
        caption.trim() &&
        caption.length <= captionMax &&
        !hasPlaceholder(caption),
      name + "Finish the caption.",
    );
    requireThat(
      typeof when === "string" && (!when || localSlot(when, c.zone)),
      name + "Check the local date and time.",
    );
    requireThat(
      Array.isArray(media) &&
        media.length <= 10 &&
        media.every((s) => typeof s === "string" && s),
      name + "Check the attachments.",
    );
    const unchanged = !!old && sameContent(old, row);
    if (unchanged && old.edition) return old;
    requireThat(!old || canEdit(old), stale, 409);
    requireThat(Number.isSafeInteger((old?.revision ?? 0) + 1), stale, 409);
    const post = {
      ...old,
      id: old?.id || uuid(),
      edition,
      editionPlatform: platform,
      ...(prior?.sourcePost ? { sourcePost: prior.sourcePost } : {}),
      caption,
      accounts,
      when,
      media,
      revision: (old?.revision ?? 0) + 1,
      status: unchanged ? old.status : "Draft",
    };
    if (!unchanged) {
      if (old?.remote) post.localReview = true;
      delete post.reviewRequestedAt;
      delete post.note;
    }
    return post;
  });
  const issues = familyIssues(c, rows, prior?.sourcePost);
  for (const [i, errors] of issues.entries())
    if (canEdit(staged[i]))
      requireThat(
        !errors.length,
        ruleFor(rows[i].platform).name + ": " + errors[0],
      );
  return [...staged, ...c.posts.filter((p) => !family.includes(p))];
}
