import { workspaceNameKey } from "./client/workspace-name.js";
import { validZone } from "./branding.js";
import { providerAccount, requireOk as check } from "./providers.js";

// A Zernio profile is a client's identity. Names decide the first match with
// ZUOPS, so two clients may never share one.
export function newClient(clients, input) {
  const name =
    typeof input?.name === "string"
      ? input.name.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
      : "";
  check(name.length >= 2 && name.length <= 100, "Enter the client’s name.");
  const key = workspaceNameKey(name);
  check(key, "Use at least one letter or number in the name.");
  check(
    !clients.some((c) => !c.agencyOnly && workspaceNameKey(c.name) === key),
    "You already have a client with this name.",
    409,
  );
  const zone = validZone(input.zone);
  check(zone, "Choose the client’s time zone.");
  return { name, zone };
}

export function addClient(db, { name, zone }, profile) {
  const id = profile?.id;
  check(
    typeof id === "string" &&
      id &&
      !db.clients.some((c) => c.id === id || c.profiles?.includes(id)) &&
      !(db.profileHistory || []).some(([key]) => key === "profile:" + id),
    "Couldn’t confirm the new client. Choose Review sync impact to check before trying again.",
    502,
  );
  const client = {
    id,
    name,
    zone,
    accounts: [],
    profiles: [id],
    posts: [],
    google: "",
  };
  return {
    client,
    db: {
      ...db,
      clients: [...db.clients, client],
      profileHistory: [...(db.profileHistory || []), ["profile:" + id, id]],
      profileLabels: [...(db.profileLabels || []), { id, name }],
    },
  };
}

// Pick up accounts a client just connected, without refreshing the agency.
// This only adds accounts or updates their status. Moves, removals and
// matched groups still need the full, reviewed sync.
export function foundAccounts(db, c, rows) {
  check(
    !c.demo && !c.agencyOnly && c.profiles.length > 0,
    "Create a Zernio profile for this client first.",
    409,
  );
  check(
    !c.matchState && !c.matchMissing,
    "This client’s profiles were matched by hand. Use Review sync impact to update its accounts.",
    409,
  );
  const mine = rows.filter((a) => c.profiles.includes(a?.profileId));
  check(
    mine.every((a) => typeof a.id === "string" && a.id && a.platform) &&
      new Set(mine.map((a) => a.id)).size === mine.length,
    "Zernio returned an unexpected account list. Try again.",
    502,
  );
  const history = new Map(db.profileHistory || []);
  for (const { id } of mine)
    check(
      (history.get("account:" + id) ?? c.id) === c.id &&
        !db.clients.some(
          (other) => other !== c && other.accounts.some((a) => a.id === id),
        ),
      "An account here was linked to another client. Use Review sync impact to sort it out.",
      409,
    );
  const latest = new Map(mine.map((a) => [a.id, providerAccount(a)]));
  const known = new Set(c.accounts.map((a) => a.id));
  const added = [...latest.values()].filter((a) => !known.has(a.id));
  return {
    accounts: [
      ...c.accounts.map((a) =>
        latest.has(a.id) ? { ...a, status: latest.get(a.id).status } : a,
      ),
      ...added,
    ],
    added,
  };
}
