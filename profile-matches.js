import { createHash } from "node:crypto";
import { workspaceNameKey } from "./client/workspace-name.js";

const order = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const revision = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function requireMatch(condition, message, status = 400) {
  if (!condition) throw Object.assign(Error(message), { status });
}
export const held = (c) => !!c.matchState && c.matchState !== "confirmed";
export function profileOwners(db) {
  return new Map(
    (db.matchSets || []).flatMap((set) =>
      set.pairs.map((p) => [p.profile, p.workspace]),
    ),
  );
}

// Keep existing decisions together by IDs, including after a rename. A new
// collision merges the affected sets and requires an operator to review again.
function components(db) {
  const clients = db.clients.filter((c) => !c.demo && !c.agencyOnly);
  const groups = new Map(clients.map((c) => [c.id, new Set([c])]));
  const keys = new Map();
  function join(a, b) {
    const left = groups.get(a),
      right = groups.get(b);
    if (!left || !right || left === right) return;
    for (const c of right) {
      left.add(c);
      groups.set(c.id, left);
    }
  }
  for (const c of clients) {
    const name = workspaceNameKey(c.name);
    const labels = [
      "name:" + name,
      ...c.profiles.map((p) => "profile:" + p),
      ...c.accounts.filter((a) => a.profileId).map((a) => "account:" + a.id),
    ];
    for (const key of labels) {
      if (keys.has(key)) join(c.id, keys.get(key));
      else keys.set(key, c.id);
    }
  }
  // Do not silently transfer a profile or account when its provider name changes.
  // Keep last-known owners even when an ID vanishes for one or more syncs.
  for (const [key, owner] of db.profileHistory || [])
    join(owner, keys.get(key));
  for (const set of db.matchSets || []) {
    const ids = set.members.filter((id) => groups.has(id));
    for (const id of ids) join(ids[0], id);
    for (const p of set.pairs) join(ids[0], keys.get("profile:" + p.profile));
  }
  return [...new Set(groups.values())].map((set) => [...set].sort(order));
}
// Former owners can be explicitly retired, never selected as a destination.
const formerOwner = (c) => !c.workspace || !!c.matchMissing;
function inspect(db, clients) {
  const history = new Map(db.profileHistory || []);
  const members = clients.map((c) => c.id);
  const previous = (db.matchSets || []).filter((s) =>
    s.members.some((id) => members.includes(id)),
  );
  const profiles = clients
    .flatMap((c) =>
      c.profiles.map((id) => ({
        id,
        name: db.profileLabels?.find((x) => x.id === id)?.name || "",
        owner: c.id,
        previousOwner: history.get("profile:" + id) || c.id,
        accounts: c.accounts
          .filter((a) => a.profileId === id)
          .map(({ id, platform, displayName, username, status }) => ({
            id,
            platform,
            displayName,
            username,
            status,
          }))
          .sort(order),
      })),
    )
    .sort(order);
  const accounts = profiles.flatMap((p) => p.accounts.map((a) => a.id));
  const missing = previous.flatMap((s) =>
    s.pairs
      .filter((pair) => !profiles.some((p) => p.id === pair.profile))
      .map((x) => x.profile),
  );
  const canRetire =
    !!db.postsSyncedAt &&
    Array.isArray(db.profileLabels) &&
    missing.every((id) => !db.profileLabels.some((p) => p.id === id));
  const former = clients.filter(formerOwner).map((c) => c.id);
  const eligible = clients.filter((c) => !formerOwner(c));
  let problem = "";
  if (
    !eligible.length ||
    eligible.some((c) => c.workspace !== c.id || !workspaceNameKey(c.name)) ||
    (former.length && !db.postsSyncedAt)
  )
    problem = "Check the workspace IDs and names, then sync both providers.";
  else if (!profiles.length || (missing.length && !canRetire))
    problem =
      "A posting profile is missing. Check Zernio and sync both providers.";
  else if (
    new Set(profiles.map((p) => p.id)).size !== profiles.length ||
    new Set(accounts).size !== accounts.length ||
    clients.some((c) =>
      c.accounts.some((a) => !c.profiles.includes(a.profileId)),
    )
  )
    problem =
      "Account ownership is unclear. Check the provider records before matching.";
  const roster = revision([
    clients.map((c) => [c.id, c.workspace, c.name, c.zone, !!c.matchMissing]),
    profiles.map((p) => [
      p.id,
      p.name,
      p.accounts.map((a) => [
        a.id,
        a.platform,
        a.username || "",
        a.displayName || "",
      ]),
    ]),
  ]);
  return { members, previous, profiles, roster, problem, missing, former };
}
function removeLinks(c) {
  for (const key of ["link", "reviewerLink", "connectLink", "connectUrl"])
    delete c[key];
  c.invites = [];
}
function detachLostAccounts(c) {
  const owned = new Set(c.accounts.map((a) => a.id));
  c.posts = c.posts.map((p) => {
    if (
      p.remote ||
      p.agencyOnly ||
      p.dispatch ||
      !p.accounts?.some((id) => !owned.has(id))
    )
      return p;
    const draft = {
      ...p,
      accounts: [],
      status: "Draft",
      revision: (p.revision || 0) + 1,
    };
    delete draft.reviewRequestedAt;
    return draft;
  });
}

// Carry forward a verified decision across a cosmetic account label update.
// A display name is the only field allowed to differ, and only for the
// same provider account with an unchanged, nonempty handle. Never turn a
// guessed import, pending choice, or historical owner into a confirmation.
function sameVerifiedAccounts(before, db, clients, prior) {
  if (
    !before ||
    prior.state !== "confirmed" ||
    prior.outstanding?.length !== 0 ||
    prior.members.length !== clients.length ||
    !prior.confirmedAt
  )
    return false;
  const previous = before.clients.filter((c) => prior.members.includes(c.id));
  if (
    previous.length !== clients.length ||
    new Set(previous.map((c) => c.id)).size !== clients.length
  )
    return false;
  const history = new Map(before.profileHistory);
  if (history.size !== before.profileHistory?.length) return false;
  const oldAccounts = new Map();
  for (const c of previous) {
    if (
      c.matchState !== "confirmed" ||
      c.matchMissing ||
      c.reportingHold ||
      c.workspace !== c.id ||
      c.link ||
      c.reviewerLink ||
      c.connectLink ||
      c.connectUrl ||
      c.invites?.length ||
      before.audienceHolds?.includes(c.id) ||
      db.audienceHolds?.includes(c.id) ||
      !c.profiles.length
    )
      return false;
    for (const id of c.profiles)
      if (history.get("profile:" + id) !== c.id) return false;
    for (const a of c.accounts) {
      if (
        !a.id ||
        oldAccounts.has(a.id) ||
        history.get("account:" + a.id) !== c.id
      )
        return false;
      oldAccounts.set(a.id, a);
    }
  }
  const saved = inspect(before, previous.sort(order));
  if (
    saved.problem ||
    saved.roster !== prior.roster ||
    saved.previous.length !== 1 ||
    saved.previous[0].state !== "confirmed" ||
    saved.previous[0].roster !== prior.roster ||
    !saved.profiles.every((p) =>
      prior.pairs.some((x) => x.profile === p.id && x.workspace === p.owner),
    )
  )
    return false;
  if (
    clients.some(
      (c) =>
        c.matchMissing ||
        c.reportingHold ||
        c.invites?.length ||
        c.accounts.some(
          (a) => !a.status || oldAccounts.get(a.id)?.status !== a.status,
        ),
    )
  )
    return false;
  const original = clients.map((c) => ({
    ...c,
    accounts: c.accounts.map((a) => {
      const old = oldAccounts.get(a.id);
      if (
        !old ||
        old.profileId !== a.profileId ||
        typeof a.username !== "string" ||
        !a.username.trim() ||
        a.username !== old.username
      )
        return a;
      return { ...a, displayName: old.displayName };
    }),
  }));
  return inspect(db, original).roster === prior.roster;
}

// Called when a saved snapshot is loaded and on a staged sync. Only a
// successful read of posting data may activate a pending decision.
export function refreshMatches(
  db,
  postSync = false,
  invitations = new Set(),
  before = null,
) {
  const next = [];
  const history = new Map(db.profileHistory || []);
  const previousOwners = new Set(
    [...history]
      .filter(([key]) => key.startsWith("profile:"))
      .map(([, owner]) => owner),
  );
  const replacement = (c) =>
    postSync &&
    ((previousOwners.has(c.id) && !c.profiles.length) ||
      ((previousOwners.has(c.id) ||
        c.link ||
        c.reviewerLink ||
        c.connectLink ||
        c.connectUrl) &&
        c.profiles.some((id) => history.get("profile:" + id) !== c.id)));
  for (const clients of components(db)) {
    // A hold asks which ZUOPS workspace owns a profile. Without ZUOPS there is
    // nothing to choose: each profile is its own client. If an account moved
    // between them in Zernio, end their sharing links instead of pausing.
    // A client saved by an earlier version may still hold two profiles. Keep it
    // paused until a sync has separated them, or a link could show both.
    if (
      clients.every(
        (c) => !c.workspace && !c.matchMissing && c.profiles.length < 2,
      ) &&
      !db.matchSets?.some(
        (s) =>
          s.pairs.length &&
          s.members.some((id) => clients.some((c) => c.id === id)),
      )
    ) {
      const moved = clients.some((c) =>
        [
          ...c.profiles.map((id) => "profile:" + id),
          ...c.accounts
            .filter((a) => a.profileId)
            .map((a) => "account:" + a.id),
        ].some((key) => history.has(key) && history.get(key) !== c.id),
      );
      for (const c of clients) {
        if (moved && postSync) removeLinks(c);
        delete c.matchState;
      }
      continue;
    }
    if (
      ((clients.length === 1 && clients[0].profiles.length < 2) ||
        clients.every((c) => !c.profiles.length)) &&
      !clients.some(
        (c) =>
          c.matchState ||
          c.matchMissing ||
          replacement(c) ||
          db.matchSets?.some((s) => s.members.includes(c.id)),
      )
    )
      continue;
    const { members, previous, profiles, roster, problem, missing } = inspect(
      db,
      clients,
    );
    const prior = previous.length === 1 ? previous[0] : null;
    const pairs = previous.flatMap((s) => s.pairs);
    // Dropping a local URL doesn't invalidate a provider-issued invitation.
    // Only an explicit posting read can clear this gate.
    const outstanding = postSync
      ? profiles.filter((p) => invitations.has(p.id)).map((p) => p.id)
      : previous.flatMap((s) => s.outstanding || []);
    const aligned = profiles.every((p) =>
      pairs.some((pair) => pair.profile === p.id && pair.workspace === p.owner),
    );
    let state = "review";
    if (
      !problem &&
      prior?.roster === roster &&
      pairs.length === profiles.length
    ) {
      if (prior.state === "pending")
        state =
          postSync && aligned && !outstanding.length ? "confirmed" : "pending";
      if (prior.state === "confirmed" && aligned) state = "confirmed";
    }
    const continued =
      state === "review" &&
      postSync &&
      prior?.state === "confirmed" &&
      aligned &&
      !problem &&
      !missing.length &&
      !outstanding.length &&
      pairs.length === profiles.length &&
      sameVerifiedAccounts(before, db, clients, prior);
    if (continued) state = "confirmed";
    const changed = prior?.state !== state;
    for (const c of clients) {
      c.matchState =
        state === "confirmed" && (!c.profiles.length || formerOwner(c))
          ? "unassigned"
          : state;
      if (
        held(c) &&
        (postSync ||
          c.matchMissing ||
          (previous.length && (changed || !prior?.members.includes(c.id))))
      )
        removeLinks(c);
      if (changed && postSync && state === "confirmed") detachLostAccounts(c);
    }
    next.push({
      members,
      pairs,
      state,
      roster: continued ? roster : prior?.roster || null,
      outstanding: state === "confirmed" ? [] : outstanding,
      confirmedAt: prior?.confirmedAt || null,
    });
  }
  for (const c of db.clients.filter((c) => !c.demo && !c.agencyOnly)) {
    // Provider guesses are not ownership decisions. Keep provenance until
    // the pending match has passed an independent posting read.
    const remember = (key) => {
      if (!held(c) || !history.has(key)) history.set(key, c.id);
    };
    for (const id of c.profiles) remember("profile:" + id);
    for (const a of c.accounts) if (a.profileId) remember("account:" + a.id);
  }
  db.profileHistory = [...history];
  db.matchSets = next;
  return db;
}

function lookup(db, id) {
  const clients = components(db).find((rows) =>
    rows.some((c) => c.id === id && c.matchState),
  );
  requireMatch(clients, "No profile match to review.", 404);
  const { previous, profiles, roster, problem, missing, former } = inspect(
    db,
    clients,
  );
  const set = previous[0];
  const workspaces = clients.map((c) => ({
    id: c.id,
    matchState: c.matchState,
    name: c.name,
    zone: c.zone,
    website: c.website || "",
    drafts: c.posts.filter((p) => !p.remote && !p.agencyOnly).length,
    links: [c.link, c.connectLink, c.reviewerLink].filter(
      (x) => x?.expires > Date.now(),
    ).length,
    accountsInUse: c.posts
      .filter((p) => !p.remote && !p.agencyOnly && p.accounts?.length)
      .map((p) => p.accounts),
  }));
  const view = {
    state: set.state,
    confirmedAt: set.confirmedAt,
    workspaces,
    profiles,
    problem,
    pairs: set.pairs,
    missing,
    former,
    outstanding: set.outstanding || [],
  };
  return {
    set,
    roster,
    clients,
    view: {
      ...view,
      revision: revision([
        view,
        db.syncedAt,
        roster,
        clients.map((c) => [
          c.link,
          c.reviewerLink,
          c.connectLink,
          c.connectUrl,
        ]),
      ]),
    },
  };
}
export function matchReview(db, id) {
  return lookup(db, id).view;
}
export function stageMatches(db, id, body) {
  const { set, roster, clients, view } = lookup(db, id);
  requireMatch(
    body?.revision === view.revision,
    "The roster changed. Reload and review the matches again.",
    409,
  );
  requireMatch(!view.problem, view.problem, 409);
  if (view.missing.length)
    requireMatch(
      JSON.stringify(body.retire) === JSON.stringify(view.missing),
      "Confirm retirement of the missing profiles.",
    );
  if (view.former.length)
    requireMatch(
      JSON.stringify(body.retireOwners) === JSON.stringify(view.former),
      "Confirm retirement of the former owners.",
    );
  const rows = body.pairs;
  requireMatch(
    body.confirm === true &&
      Array.isArray(rows) &&
      rows.length === view.profiles.length,
    "Review and confirm every profile.",
  );
  const pairs = view.profiles.map((p) => {
    const row = rows.find((r) => r?.profile === p.id);
    requireMatch(
      row && clients.some((c) => c.id === row.workspace && !formerOwner(c)),
      "Choose a workspace for each profile in this group.",
    );
    return { profile: p.id, workspace: row.workspace };
  });
  requireMatch(
    set.state === "review" ||
      JSON.stringify(set.pairs) !== JSON.stringify(pairs),
    "These matches have already been saved.",
    409,
  );
  const next = {
    ...db,
    matchSets: db.matchSets.map((s) =>
      s !== set
        ? s
        : {
            members: set.members,
            outstanding: set.outstanding || [],
            pairs,
            roster,
            state: "pending",
            confirmedAt: new Date().toISOString(),
          },
    ),
    clients: db.clients.map((c) => {
      if (!clients.includes(c)) return c;
      const changed = { ...c, matchState: "pending" };
      removeLinks(changed);
      return changed;
    }),
  };
  return next;
}
