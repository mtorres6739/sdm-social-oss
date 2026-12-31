// Agency calendar only. Verify the source of an import independently of
// the client assignment. Never use these display hints as an access grant.
import { createHash } from "node:crypto";
import { held } from "./profile-matches.js";
import { previewPosts } from "./client/calendar-recovery.js";

function uniqueOwner(rows, key) {
  const owners = new Map();
  for (const row of rows) {
    const id = key(row);
    if (typeof id === "string" && id.trim())
      owners.set(id, owners.has(id) ? null : row);
  }
  return (id) => owners.get(id);
}

const nameKey = (value) =>
  typeof value === "string"
    ? value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase()
    : "";

export function calendarCheck(db, c) {
  if (!held(c) || c.demo || c.agencyOnly) return null;
  const client = uniqueOwner(db.clients, (row) => row.id);
  if (client(c.id) !== c) return null;
  const owners = db.clients.filter((row) => !row.agencyOnly && !row.demo);
  const profile = uniqueOwner(
    owners.flatMap((row) => row.profiles.map((id) => ({ id, row }))),
    (p) => p.id,
  );
  const account = uniqueOwner(
    owners.flatMap((row) => row.accounts.map((a) => ({ a, row }))),
    (x) => x.a.id,
  );
  const label = uniqueOwner(db.profileLabels || [], (p) => p.id);
  const remote = uniqueOwner(
    db.clients.flatMap((row) => row.posts.filter((p) => p.remote)),
    (p) => p.id,
  );
  const local = uniqueOwner(c.posts, (p) => p.id);
  const labels = new Map();
  for (const [n, id] of [...c.profiles].sort().entries()) {
    const title = label(id)?.name;
    labels.set(
      id,
      "Profile " + (n + 1) + (title && title !== id ? " · " + title : ""),
    );
  }
  function sourceOf(row, p, localPost) {
    if (p.agencyOnly || p.archivedReview || localPost(p.id) !== p) return null;
    if (!p.remote) return "Local post";
    // The agency's draft edits belong to their original workspace, not
    // to a possibly reassigned remote profile.
    if (p.localReview) return "Local review copy";
    if (
      remote(p.id) !== p ||
      !Array.isArray(p.accounts) ||
      !p.accounts.length ||
      new Set(p.accounts).size !== p.accounts.length ||
      !Array.isArray(p.historicalChannels) ||
      p.historicalChannels.length !== p.accounts.length
    )
      return null;
    let source;
    for (const [i, id] of p.accounts.entries()) {
      const match = account(id);
      if (
        !match ||
        match.row !== row ||
        !match.a.platform ||
        match.a.platform !== p.historicalChannels[i]
      )
        return null;
      const pid = match.a.profileId;
      if (profile(pid)?.row !== row || (source && pid !== source)) return null;
      source = pid;
    }
    return { profile: source };
  }
  const sources = c.posts.map((p) => {
    const source = sourceOf(c, p, local);
    return source?.profile ? labels.get(source.profile) || null : source;
  });

  // Network filters need platform names, not destination IDs. Local drafts
  // have no historical channels and may have lost their original account.
  const channels = c.posts.map((p, i) => {
    if (!sources[i] || !Array.isArray(p.accounts)) return [];
    const names = p.accounts.map((id, index) => {
      if (p.remote && Array.isArray(p.historicalChannels))
        return p.historicalChannels[index];
      const owner = account(id);
      return owner?.row === c ? owner.a.platform : null;
    });
    return [
      ...new Set(
        names.filter(
          (name) =>
            typeof name === "string" && /^[a-z][a-z0-9_-]{0,39}$/i.test(name),
        ),
      ),
    ];
  });

  // A name collision may pool the imports in a sibling workspace. Link to
  // its actual calendar rather than copying posts into the guessed owner.
  const sets = (db.matchSets || []).filter((s) => s.members.includes(c.id));
  const related = [];
  if (sets.length === 1 && c.matchState !== "unassigned" && !c.matchMissing) {
    const set = sets[0];
    for (const id of new Set(set.members)) {
      const sibling = client(id);
      if (
        !sibling ||
        sibling === c ||
        !held(sibling) ||
        sibling.demo ||
        sibling.agencyOnly
      )
        continue;
      const siblingPost = uniqueOwner(sibling.posts, (p) => p.id);
      const withPosts = new Set(
        sibling.posts
          .map((p) => sourceOf(sibling, p, siblingPost)?.profile)
          .filter(Boolean),
      );
      if (!withPosts.size) continue;
      const suggested = [...withPosts].some((pid) => {
        const pairs = set.pairs.filter((x) => x.profile === pid);
        if (pairs.length)
          return pairs.length === 1 && pairs[0].workspace === c.id;
        const key = nameKey(label(pid)?.name);
        return (
          key &&
          key === nameKey(c.name) &&
          owners.filter((x) => nameKey(x.name) === key).length === 1
        );
      });
      if (suggested || !sources.some((x) => x?.startsWith("Profile ")))
        related.push({ id, name: sibling.name, suggested: !!suggested });
    }
  }
  return {
    sources,
    channels,
    related: related.sort((a, b) => Number(b.suggested) - Number(a.suggested)),
  };
}

// Index the full roster (including archives) for this saved snapshot only.
// Even repeated entries in one library are ambiguous. Never probe a URL.
export function savedMedia(db) {
  const owner = uniqueOwner(
    db.clients.flatMap((row) =>
      (Array.isArray(row.library) ? row.library : []).map((src) => ({
        row,
        src,
      })),
    ),
    (x) => x.src,
  );
  return (c, src) => {
    if (typeof src !== "string" || !src.startsWith("/media/")) return "other";
    return /^\/media\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/.test(
      src,
    ) && owner(src)?.row === c
      ? "eligible"
      : "unverified";
  };
}

function pictures(db, c, check) {
  const classify = savedMedia(db);
  const rows = new Map();
  for (const [i, p] of c.posts.entries()) {
    if (!check.sources[i]) continue;
    const files = Array.isArray(p.media) ? p.media : [];
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          c.id,
          p.id,
          p.version,
          p.revision,
          p.caption,
          p.when,
          p.accounts,
          check.sources[i],
          check.channels[i],
          files,
        ]),
      )
      .digest("hex");
    const photos = [];
    let unverifiedLinks = 0;
    for (const [index, src] of files.entries()) {
      const status = classify(c, src);
      if (status === "unverified") unverifiedLinks++;
      if (status === "eligible")
        photos.push({ src, ref: revision + "-" + index });
    }
    rows.set(p.id, {
      revision,
      photos,
      unavailable: files.length - photos.length,
      unverifiedLinks,
    });
  }
  return rows;
}

// A URL is a selector, not a grant. Recheck the current saved record,
// active hold and library ownership on every authenticated image read.
export function calendarPhoto(db, c, ref) {
  const check = calendarCheck(db, c);
  if (!check) return null;
  for (const item of pictures(db, c, check).values()) {
    const photo = item.photos.find((x) => x.ref === ref);
    if (photo) return photo.src;
  }
  return null;
}

// No post or account IDs, source URLs, grants or brand material.
export function heldCalendar(db, c, authorized) {
  const { id, name, zone, matchState } = c;
  const result = {
    id,
    name,
    zone,
    matchState,
    workspace: !!c.workspace,
    profiles: [],
    accounts: [],
    posts: [],
  };
  if (!authorized) return result;
  const check = calendarCheck(db, c);
  if (!check) return result;
  const images = pictures(db, c, check);
  result.posts = previewPosts({ ...c, calendarCheck: check }).map((post) => {
    const { revision, photos, unavailable, unverifiedLinks } = images.get(
      post.id,
    );
    return {
      ...post,
      id: "preview-" + revision,
      accounts: post.historicalChannels.map(() => null),
      media: photos.map(
        (x) =>
          "/api/agency/calendar-photo/" +
          encodeURIComponent(c.id) +
          "/" +
          x.ref,
      ),
      unavailable,
      unverifiedLinks,
    };
  });
  result.calendarCheck = {
    related: check.related,
    omitted: c.posts.length - result.posts.length,
  };
  return result;
}
