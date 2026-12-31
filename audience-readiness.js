// Private, descriptive screening of saved publishing evidence. This module
// has no provider client and returns no reusable provider identifiers.
import { savedTimestamp } from "./client/analytics.js";
import { localNow } from "./client/planning.js";
import { workspaceNameKey } from "./client/workspace-name.js";
import { refreshMatches } from "./profile-matches.js";

const allowed = new Set(["instagram", "facebook", "linkedin"]);
const valid = (id) =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const label = (value, fallback, identifiers) =>
  typeof value === "string" &&
  value.trim() &&
  !identifiers.has(value.trim()) &&
  !/https?:\/\//i.test(value)
    ? value.trim().slice(0, 140)
    : fallback;

// Keep ambiguity visible. A Map constructed directly from history pairs can
// silently accept the last of two contradictory assignments.
function unique() {
  const map = new Map();
  return {
    add(key, value) {
      map.set(key, map.has(key) ? null : value);
    },
    get(key) {
      return map.get(key);
    },
  };
}
function assignmentIndex(db) {
  const history = unique(),
    groups = unique();
  for (const [key, id] of db.profileHistory || []) history.add(key, id);
  for (const set of db.matchSets || []) {
    // A competing destination counts even when a malformed record omits
    // its target from the declared members.
    const references = new Set(set.members.map((id) => "workspace:" + id));
    for (const pair of set.pairs) {
      references.add("workspace:" + pair.workspace);
      references.add("profile:" + pair.profile);
    }
    for (const key of references) groups.add(key, set);
  }
  return { history, groups };
}

function confirmedAssignment(c, { groups, history }) {
  const { id, profiles } = c,
    profile = profiles[0],
    group = groups.get("workspace:" + id);
  return (
    c.matchState === "confirmed" &&
    profiles.length === 1 &&
    !!group &&
    group === groups.get("profile:" + profile) &&
    group.state === "confirmed" &&
    group.members.includes(id) &&
    group.outstanding?.length === 0 &&
    group.pairs.filter((p) => p.profile === profile).length === 1 &&
    group.pairs.filter((p) => p.workspace === id).length === 1 &&
    group.pairs.some((p) => p.workspace === id && p.profile === profile) &&
    history.get("profile:" + profile) === id &&
    c.accounts.every((a) => history.get("account:" + a.id) === id)
  );
}

// Profile reconciliation may fill in missing history and collapse duplicate
// keys. Preserve those gaps for screening only, across restores and unrelated
// saves. Only a successful post sync can supply fresh ownership evidence.
export function restoreRoster(db) {
  const index = assignmentIndex(db);
  const prior = new Set(db.audienceHolds || []);
  const evidence = new Set(
    db.clients.filter((c) => confirmedAssignment(c, index)),
  );
  refreshMatches(db);
  for (const c of db.clients) {
    if (
      c.matchState === "confirmed" &&
      c.profiles.length === 1 &&
      !evidence.has(c)
    )
      prior.add(c.id);
  }
  if (prior.size) db.audienceHolds = [...prior];
  return db;
}

export function reconciledRoster(db) {
  // Reconcile a projection, not the live directory. Don't copy captions,
  // private notes, sharing grants or media into this calculation.
  return refreshMatches({
    clients: db.clients.map(
      ({
        id,
        workspace,
        name,
        zone,
        demo,
        agencyOnly,
        matchMissing,
        matchState,
        profiles,
        accounts,
      }) => ({
        id,
        workspace,
        name,
        zone,
        demo,
        agencyOnly,
        matchMissing,
        matchState,
        profiles,
        accounts,
        posts: [],
      }),
    ),
    profileHistory: db.profileHistory,
    matchSets: db.matchSets,
    profileLabels: db.profileLabels,
    postsSyncedAt: db.postsSyncedAt,
  });
}

function indexRoster(db) {
  const ids = unique(),
    workspaces = unique(),
    profiles = unique(),
    accounts = unique(),
    posts = unique();
  const identifiers = new Set();
  for (const c of db.clients) {
    ids.add(c.id, c);
    identifiers.add(c.id);
    if (c.workspace) {
      workspaces.add(c.workspace, c);
      identifiers.add(c.workspace);
    }
    for (const id of c.profiles) {
      profiles.add(id, c);
      identifiers.add(id);
    }
    for (const account of c.accounts) {
      accounts.add(account.id, c);
      identifiers.add(account.id);
    }
    for (const p of c.posts) if (p.remote) posts.add(p.id, p);
  }
  const copy = reconciledRoster(db);
  const confirmed = new Set(
    copy.clients.filter((c) => c.matchState === "confirmed").map((c) => c.id),
  );
  return {
    ids,
    workspaces,
    profiles,
    accounts,
    posts,
    ...assignmentIndex(db),
    identifiers,
    holds: new Set(db.audienceHolds || []),
    confirmed,
  };
}

// Date.parse can silently normalize February 30 to a different day.
export function pendingExpiry(invitation, now) {
  const expiry = savedTimestamp(invitation?.expiresAt, "UTC");
  return !expiry?.isValid || expiry.toMillis() > now.getTime();
}

function clientCheck(c, index, now) {
  const { id, workspace, profiles, matchState } = c;
  if (!valid(id) || !workspaceNameKey(c.name) || index.ids.get(id) !== c)
    return "identity";
  if (workspace !== id || index.workspaces.get(id) !== c || c.matchMissing)
    return "workspace";
  if (c.reportingHold || (matchState && matchState !== "confirmed"))
    return "hold";
  if (profiles.length !== 1) return "profile";
  if (matchState !== "confirmed") return "implicit";
  const profile = profiles[0];
  if (
    !valid(profile) ||
    index.profiles.get(profile) !== c ||
    !index.confirmed.has(id) ||
    index.holds.has(id) ||
    !confirmedAssignment(c, index)
  )
    return "hold";
  // New connection invitations can be issued after the last matching
  // decision. Treat missing or malformed expiry as still outstanding.
  if (c.invites?.some((i) => pendingExpiry(i, now))) return "invitation";
  if (!c.accounts.length) return "accounts";
  if (
    c.accounts.some(
      (a) =>
        !valid(a.id) ||
        index.accounts.get(a.id) !== c ||
        a.profileId !== profile,
    )
  )
    return "mapping";
  return null;
}

function distinctLabel(used, name, kind) {
  let result = name,
    n = 1;
  while (used.has(result)) result = name + " · " + kind + " " + ++n;
  used.add(result);
  return result;
}

function accountRows(c, index, stamp, now) {
  const clock = localNow(c, now);
  const source = !clock.isValid
    ? "zone"
    : !stamp
      ? "unknown"
      : stamp.setZone(c.zone).toFormat("yyyy-MM") < clock.toFormat("yyyy-MM")
        ? "stale"
        : null;
  const names = new Set();
  const rows = new Map(
    [...c.accounts]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((a) => {
        const supported = allowed.has(a.platform);
        const network = supported ? a.platform : "other";
        const reason = !supported
          ? "unsupported"
          : a.status !== "connected"
            ? "connection"
            : source;
        const name = label(
          a.displayName,
          label(a.username, "Unnamed account", index.identifiers),
          index.identifiers,
        );
        return [
          a.id,
          {
            name: distinctLabel(names, name, "Account"),
            network,
            reason,
            posts: reason ? null : 0,
          },
        ];
      }),
  );
  const local = unique();
  for (const post of c.posts) local.add(post.id, post);
  for (const post of c.posts) {
    if (
      post.status !== "Published" ||
      post.remote !== true ||
      post.agencyOnly ||
      !valid(post.id) ||
      local.get(post.id) !== post ||
      index.posts.get(post.id) !== post
    )
      continue;
    const { accounts: ids, historicalChannels: channels } = post;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      !Array.isArray(channels) ||
      ids.length !== channels.length ||
      new Set(ids).size !== ids.length
    )
      continue;
    // Evaluate the WHOLE cross-post before crediting any destination.
    // An X, missing, unsupported or moved destination rules out all its rows.
    if (
      !ids.every((id, i) => {
        const target = rows.get(id);
        return target && !target.reason && target.network === channels[i];
      })
    )
      continue;
    for (const id of ids) rows.get(id).posts++;
  }
  return [...rows.values()].map((row) => ({
    ...row,
    reason: row.reason || (row.posts ? "candidate" : "empty"),
  }));
}

export function audienceReadiness(db, now = new Date()) {
  const index = indexRoster(db);
  const saved = savedTimestamp(db.postsSyncedAt, "UTC");
  const stamp =
    saved?.isValid && saved.toMillis() <= now.getTime() ? saved : null;
  const names = new Set();
  const clients = db.clients
    .filter((c) => !c.demo && !c.agencyOnly)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    .map((c) => {
      const name = distinctLabel(
        names,
        label(c.name, "Unnamed client", index.identifiers),
        "Workspace",
      );
      const reason = clientCheck(c, index, now);
      return {
        name,
        reason,
        accounts: reason ? [] : accountRows(c, index, stamp, now),
      };
    });
  return { postsSyncedAt: stamp?.toISO() ?? null, clients };
}
