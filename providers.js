import { workspaceNameKey as clean } from "./client/workspace-name.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { credentials } from "./agency-auth.js";
import { DateTime } from "luxon";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { sampleDemo, bakery } from "./demo.js";
import { defaultZone, validZone } from "./branding.js";
export const requireOk = (ok, msg, status = 400) => {
  if (!ok) throw Object.assign(new Error(msg), { status });
};

// Optional private/aliases.json: { "Name in Zernio": "Name in ZUOPS" } for
// businesses that are listed differently by each provider.
let aliases;
function profileAliases() {
  if (aliases) return aliases;
  aliases = new Map();
  if (!existsSync("private/aliases.json")) return aliases;
  const saved = JSON.parse(readFileSync("private/aliases.json", "utf8"));
  requireOk(
    saved && typeof saved === "object" && !Array.isArray(saved),
    "private/aliases.json must be an object of names.",
  );
  for (const [from, to] of Object.entries(saved)) {
    requireOk(typeof to === "string", "Check private/aliases.json.");
    aliases.set(from, to);
  }
  return aliases;
}
export function accountListings(c) {
  return [
    ...new Set(
      [...c.accounts, ...(c.zuAccounts || [])]
        .filter((a) => a.platform === "googlebusiness")
        .map((a) => a.displayName),
    ),
  ].join(", ");
}
export function providerArchive(clients, posts, accounts) {
  const assigned = new Set(
    clients.filter((c) => !c.demo && !c.agencyOnly).flatMap((c) => c.profiles),
  );
  const unmatched = posts.filter(
    (p) =>
      p.platforms?.length &&
      (new Set(p.platforms.map((a) => a.profileId)).size > 1 ||
        p.platforms.some((a) => !assigned.has(a.profileId))),
  );
  if (!unmatched.length) return null;
  const destinations = unmatched.flatMap((p) => p.platforms);
  const ids = new Set(destinations.map((d) => d.accountId));
  const zone = defaultZone();
  return {
    id: "shared",
    name: "Multiple profiles",
    agencyOnly: true,
    zone,
    profiles: [],
    accounts: accounts
      .filter((a) => ids.has(a.id))
      .map(({ id, platform, displayName }) => ({ id, platform, displayName })),
    posts: fromRemote(
      {
        agencyOnly: true,
        zone,
        profiles: [...new Set(destinations.map((a) => a.profileId))],
      },
      unmatched,
    ),
  };
}

export const providerAccount = (a) => ({
  id: a.id,
  platform: a.platform,
  profileId: a.profileId,
  displayName: a.displayName || a.username,
  username: a.username,
  status: a.needsReconnection ? "Reconnect" : a.status,
});
export function profileLabel(p) {
  const label = p.name.startsWith("zernio-poster-org_")
    ? p.description
    : p.name;
  return profileAliases().get(label) || label || p.id;
}
// Two Zernio profiles can share a name. Number the extra ones so people can
// tell them apart, and keep each number once it has been seen: swapping them
// would send the next post to the wrong client.
function nameTwins(clients, previousClients) {
  const groups = new Map();
  for (const c of clients) {
    if (c.demo || c.workspace || c.matchMissing) continue;
    const key = clean(c.name);
    groups.set(key, [...(groups.get(key) || []), c]);
  }
  const label = (name, n) => (n === 1 ? name : name + " (" + n + ")");
  for (const twins of groups.values()) {
    if (twins.length < 2) continue;
    const before = new Map(previousClients.map((c) => [c.id, c.name]));
    const number = new Map();
    for (const c of twins)
      for (let n = 1; n <= twins.length; n++)
        if (
          before.get(c.id) === label(c.name, n) &&
          ![...number.values()].includes(n)
        )
          number.set(c, n);
    // First time: the one in use gets the plain name, then the oldest.
    const rest = twins
      .filter((c) => !number.has(c))
      .sort(
        (a, b) =>
          b.accounts.length - a.accounts.length || (a.id < b.id ? -1 : 1),
      );
    for (const c of rest) {
      let n = 1;
      while ([...number.values()].includes(n)) n++;
      number.set(c, n);
    }
    for (const [c, n] of number) c.name = label(c.name, n);
  }
}
export function directory(
  data,
  brands,
  owners = new Map(),
  previousClients = [],
) {
  let clients = [sampleDemo()];
  for (let w of data.workspaces) {
    let b = brands.find((b) => clean(b.name) === clean(w.name));
    clients.push({
      id: w.id,
      workspace: w.id,
      name: w.name,
      zone: w.timezone || defaultZone(),
      industry: b?.industry || w.industry,
      about: b?.tagline || "",
      website: b?.website || "",
      services: "",
      accounts: [],
      profiles: [],
      posts: [],
    });
  }
  for (let p of data.profiles) {
    const name = profileLabel(p);
    const owner = owners.get(p.id);
    // Names only suggest which ZUOPS workspace a profile belongs to. Without
    // one, the profile itself is the client, even if another has its name.
    let c = owner
      ? clients.find((c) => c.workspace === owner)
      : clients.find(
          (c) =>
            c.workspace && !c.matchMissing && clean(c.name) === clean(name),
        );
    // Never fall back to a same-name business if a pinned owner disappears.
    if (owner && !c) {
      // Keep a missing pinned owner's records available only for agency
      // reconciliation. Never include this placeholder in name matching.
      const prior = previousClients.find(
        (x) => x.id === owner && x.workspace === owner,
      );
      if (!prior) continue;
      c = {
        id: owner,
        workspace: owner,
        name: prior.name,
        zone: prior.zone,
        profiles: [],
        accounts: [],
        posts: [],
        matchMissing: true,
      };
      clients.push(c);
    }
    if (!c) {
      c = {
        id: p.id,
        name,
        // Agencies without ZUOPS set each time zone on the Zernio profile.
        zone: validZone(p.timezone) || defaultZone(),
        accounts: [],
        profiles: [],
        posts: [],
      };
      clients.push(c);
    }
    if (c.id === bakery) continue;
    c.profiles.push(p.id);
    for (let a of data.accounts.filter((a) => a.profileId === p.id))
      c.accounts.push(providerAccount(a));
  }
  nameTwins(clients, previousClients);
  for (let c of clients) {
    if (c.name === data.overview?.business) {
      applyOverview(c, data.overview);
      c.ideas = data.ideas;
    }
    if (!c.demo) {
      c.posts = fromRemote(c, data.posts);
      c.google = accountListings(c);
      if (c.workspace && data.googleProfiles) {
        const profiles = data.googleProfiles.filter(
          (p) => p.workspace_id === c.workspace,
        );
        if (profiles.length) applyGoogleProfiles(c, { profiles });
      }
    }
  }
  return clients;
}

export function applyGoogleProfiles(c, result) {
  const rows = result?.profiles ?? result?.locations;
  c.googleSynced = false;
  if (!Array.isArray(rows) || !c.workspace) return;

  // Keep only public listing details from the selected workspace.
  const locations = rows
    .filter((p) => p.workspace_id === c.workspace && p.connected !== false)
    .map((p) => ({
      title: p.location_title || p.name || p.title || p.business_name,
      address: p.location_address || p.address,
      category: p.category,
      description: p.description,
      rating: p.rating,
      reviews: p.review_count,
    }))
    .filter((p) => p.title);
  c.googleLocations = locations;
  if (!locations.length) return;
  c.googleSynced = true;
  c.google = locations
    .map((p) =>
      [p.title, p.address, p.category, p.description]
        .filter(Boolean)
        .join(" · "),
    )
    .join("\n");
}

export function applyOverview(c, overview) {
  const website = overview.website?.url;
  if (
    !c.website &&
    typeof website === "string" &&
    website.startsWith("https://")
  )
    c.website = website;
  const k = overview.knows;
  if (k) {
    c.about = k.summary || c.about;
    c.services = k.offerings?.join(", ") || c.services;
    if (k.voice) c.voice = k.voice;
  }
  c.zuAccounts = overview.accounts?.map(({ id, platform, name, status }) => ({
    id,
    platform: platform === "google" ? "googlebusiness" : platform,
    displayName: name,
    status,
  }));
}
// Fetch public brand information without starting Autopilot or editing any provider.
export async function missingBrandFields(c, refresh = false) {
  const workspace_id = c.workspace;
  const context = {};
  const needOverview =
    refresh || !c.services || !c.about || !c.voice || !c.website;
  const needGoogle = refresh || !c.googleLocations;
  const [overview, google] = await Promise.all([
    needOverview
      ? zuops("social_posting", { action: "overview", workspace_id }).catch(
          () => null,
        )
      : null,
    needGoogle
      ? zuops("google_business", { action: "profiles", workspace_id }).catch(
          () => null,
        )
      : null,
  ]);
  if (refresh)
    requireOk(overview || google, "ZUOPS couldn’t read this workspace.", 502);
  if (overview) {
    const details = {};
    applyOverview(details, overview);
    for (const k of ["about", "services", "website", "voice"])
      if (!c[k] && details[k]) context[k] = details[k];
    if (details.zuAccounts) context.zuAccounts = details.zuAccounts;
  }
  if (google) {
    const source = { workspace: workspace_id };
    applyGoogleProfiles(source, google);
    if (source.googleSynced) {
      context.googleLocations = source.googleLocations;
      context.googleSynced = true;
      if (!c.google) context.google = source.google;
    }
  }
  return { context, partial: !overview || !google };
}
export function fromRemote(c, posts) {
  return Array.from(
    new Map(
      posts
        .filter(
          (p) =>
            p.platforms?.length &&
            (c.agencyOnly ||
              new Set(p.platforms.map((a) => a.profileId)).size === 1) &&
            p.platforms.every((a) => c.profiles.includes(a.profileId)),
        )
        .map((p) => {
          const status =
            {
              scheduled: "Scheduled",
              published: "Published",
              draft: "Draft",
              pending_approval: "In review",
              partial: "Partial",
              publishing: "Publishing",
              failed: "Failed",
              cancelled: "Cancelled",
            }[p.status] || p.status;
          return [
            p.id,
            {
              id: p.id,
              remote: true,
              version: p.updatedAt,
              status,
              caption: p.content || p.title || "",
              accounts: p.platforms.map((a) => a.accountId),
              historicalChannels: p.platforms.map((a) => a.platform),
              ...(p.platforms.some((dest) =>
                c.accounts?.some(
                  (a) =>
                    a.id === dest.accountId &&
                    a.profileId &&
                    a.profileId !== dest.profileId,
                ),
              )
                ? { agencyOnly: true }
                : {}),
              when:
                p.scheduledFor && p.status !== "draft"
                  ? DateTime.fromISO(p.scheduledFor)
                      .setZone(c.zone)
                      .toFormat("yyyy-MM-dd'T'HH:mm")
                  : "",
              media: p.mediaItems?.map((m) => m.url).filter(Boolean) || [],
            },
          ];
        }),
    ).values(),
  );
}
export async function zernio(path, method = "GET", body, key, auth) {
  const { token } = auth || (await credentials("zernio"));
  requireOk(token, "Connect Zernio in Settings first.");
  const r = await fetch("https://api.zernio.com/v2/" + path, {
    method,
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(40000),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Object.assign(
      new Error(
        "Zernio · " +
          (json.error?.message ||
            json.message ||
            "Request failed (" +
              r.status +
              "). Check the account and try again."),
      ),
      { status: 502, provider: r.status, code: json.error?.code || json.code },
    );
  return Object.hasOwn(json, "data") ? json : { data: json };
}
export async function listAll(path) {
  let data = [],
    cursor;
  do {
    const r = await zernio(
      path +
        (path.includes("?") ? "&" : "?") +
        "limit=100" +
        (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
    );
    requireOk(Array.isArray(r.data), "Zernio returned an unexpected result.");
    data.push(...r.data);
    cursor = r.pagination?.nextCursor;
  } while (cursor);
  return data;
}
// Only forward short, public-facing diagnostics to the agency's site reader.
function websiteDiagnostic(data) {
  const detail =
    data?.error?.message ||
    data?.message ||
    data?.error ||
    data?.detail ||
    data;
  if (typeof detail !== "string") return "";
  return detail
    .replace(/https?:\/\/\S+|Bearer\s+\S+|[A-Za-z0-9_-]{32,}/gi, "…")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}
export async function zuops(name, args, auth) {
  const { token, oauth } = auth || (await credentials("zuops"));
  requireOk(token, "Connect ZUOPS in Settings to use its AI tools.");
  const endpoint = oauth
    ? "https://zuops.com/mcp"
    : "https://api.zuops.com/functions/v1/mcp-server";
  const client = new Client({ name: "sdm-social", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
    },
    fetch: (url, options) =>
      fetch(url, {
        ...options,
        redirect: "error",
        signal: options?.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(125000)])
          : AbortSignal.timeout(125000),
      }),
  });
  try {
    await client.connect(transport, { timeout: 20000 });
    const result = await client.callTool({ name, arguments: args }, undefined, {
      timeout: 125000,
    });
    const raw = result.content?.find((c) => c.type === "text")?.text;
    let value = result.structuredContent;
    if (!value && raw) {
      try {
        value = JSON.parse(raw);
      } catch {
        value = null;
      }
    }
    if (
      name === "social_posting" &&
      args.action === "read_website" &&
      (result.isError || !value || value.success === false)
    ) {
      const detail = websiteDiagnostic(value || raw);
      if (detail)
        throw Object.assign(new Error(detail), {
          status: 502,
          siteError: detail,
        });
    }
    requireOk(
      !result.isError && value,
      "ZUOPS declined the request. Check workspace access.",
      502,
    );
    requireOk(
      value?.success !== false,
      "ZUOPS could not load this workspace.",
      502,
    );
    return value.data || value;
  } catch (err) {
    if (
      name === "social_posting" &&
      args.action === "read_website" &&
      !err.siteError
    ) {
      const msg = websiteDiagnostic(err.message);
      throw Object.assign(new Error("ZUOPS could not read this website."), {
        status: 502,
        siteError: msg || "Website read failed.",
      });
    }
    if (err.status) throw err;
    requireOk(
      false,
      "ZUOPS couldn’t complete the request. Check your connection in Settings.",
      502,
    );
  } finally {
    await client.close().catch(() => {});
  }
}

export async function checkProvider(name, auth) {
  if (name === "zuops") {
    const result = await zuops("list_workspaces", {}, auth);
    requireOk(
      Array.isArray(result.workspaces),
      "Unable to read ZUOPS workspaces.",
    );
  } else {
    const result = await zernio(
      "profiles?limit=1",
      "GET",
      undefined,
      undefined,
      auth,
    );
    requireOk(Array.isArray(result.data), "Unable to read Zernio profiles.");
  }
}

export function invitationOpen(i) {
  return (
    !i.usedAt &&
    !i.revokedAt &&
    !i.isUsed &&
    !["used", "revoked", "expired", "cancelled"].includes(i.status) &&
    !(i.expiresAt && Date.parse(i.expiresAt) <= Date.now())
  );
}
export function activeInvites(rows, profileIds) {
  return rows
    .filter(
      (i) =>
        profileIds.includes(i.profileId) &&
        invitationOpen(i) &&
        (!i.expiresAt || Number.isFinite(Date.parse(i.expiresAt))),
    )
    .map((i) => ({
      platform: i.platform,
      url: i.inviteUrl || i.url,
      expiresAt: i.expiresAt,
    }))
    .filter((i) => {
      try {
        const url = new URL(i.url);
        return url.protocol === "https:" && !url.username && !url.password;
      } catch {
        return false;
      }
    });
}

// An image change is staged locally. Remove only the booking in Zernio;
// no media replacement, caption rewrite, or upload until a separate schedule.
export async function unscheduleForImage(c, post, reauthorize) {
  const changed =
    "The scheduled post changed. Check Zernio and sync before editing.";
  requireOk(
    post.remote === true &&
      /^[a-zA-Z0-9_-]+$/.test(post.id) &&
      typeof post.version === "string" &&
      post.version &&
      post.accounts.length &&
      new Set(post.accounts).size === post.accounts.length,
    changed,
    409,
  );
  const path = "posts/" + post.id;
  const auth = await credentials("zernio");
  reauthorize();
  const now = (await zernio(path, "GET", undefined, undefined, auth)).data;
  const slot = DateTime.fromISO(now?.scheduledFor || "", { zone: c.zone });
  const sameContent = (row) =>
    row?.id === post.id &&
    (row.content || row.title || "") === post.caption &&
    Array.isArray(row.platforms) &&
    row.platforms.length === post.accounts.length &&
    post.accounts.every((id) => {
      const matches = c.accounts.filter((a) => a.id === id);
      const dest = row.platforms.filter((a) => a.accountId === id);
      return (
        matches.length === 1 &&
        dest.length === 1 &&
        c.profiles.includes(dest[0].profileId) &&
        matches[0].profileId === dest[0].profileId &&
        !!matches[0].platform &&
        matches[0].platform === dest[0].platform
      );
    });
  const media = (row) => {
    const items = row?.mediaItems ?? [];
    if (!Array.isArray(items) || items.length !== post.media.length)
      return null;
    const urls = items.map((m) => m?.url);
    return urls.every((src) => {
      if (
        typeof src !== "string" ||
        !/^https:\/\//i.test(src) ||
        /[\\\s]/.test(src)
      )
        return false;
      const url = URL.parse(src);
      return url && !url.username && !url.password;
    })
      ? urls
      : null;
  };
  const prior = media(now);
  requireOk(
    sameContent(now) &&
      now.status === "scheduled" &&
      now.updatedAt === post.version &&
      slot.isValid &&
      slot.toMillis() > Date.now() + 60000 &&
      slot.toFormat("yyyy-MM-dd'T'HH:mm") === post.when &&
      prior &&
      post.media.every((s, i) => s.startsWith("/media/") || s === prior[i]),
    changed,
    409,
  );
  // There is no documented conditional PATCH. Check the returned draft too;
  // an ambiguous result must never overwrite the saved local schedule.
  const key =
    "image-draft-" +
    createHash("sha256")
      .update(JSON.stringify([c.id, post.id, post.version]))
      .digest("hex");
  reauthorize();
  const result = await zernio(path, "PATCH", { isDraft: true }, key, auth);
  const draft = result.data;
  requireOk(
    sameContent(draft) &&
      draft.status === "draft" &&
      JSON.stringify(media(draft)) === JSON.stringify(prior) &&
      typeof draft.updatedAt === "string" &&
      draft.updatedAt &&
      draft.updatedAt !== post.version,
    "Couldn’t verify the draft. Check Zernio before trying again.",
    502,
  );
  return draft.updatedAt;
}

// The same checks run before anything is claimed and again before sending.
function destinations(c, p) {
  const when = DateTime.fromISO(p.when, { zone: c.zone });
  requireOk(
    when.isValid &&
      when.toFormat("yyyy-MM-dd'T'HH:mm") === p.when &&
      when.getPossibleOffsets().length === 1,
    "Choose another time. This local time is missing or repeats when the clocks change.",
  );
  requireOk(
    when.toMillis() > Date.now() + 60000,
    "Choose a time at least one minute in the future.",
  );
  requireOk(p.accounts.length, "Select an account before scheduling.");
  return {
    platforms: p.accounts.map((id) => {
      const a = c.accounts.find((a) => a.id === id);
      requireOk(
        a && a.status === "connected",
        "Reconnect the selected account first.",
      );
      return { accountId: a.id, platform: a.platform };
    }),
    scheduledFor: when.toUTC().toISO(),
  };
}
async function upload(buf, key, auth) {
  requireOk(buf, "Choose the photo again before scheduling.");
  const { data } = await zernio(
    "media/uploads",
    "POST",
    { filename: "photo.jpg", contentType: "image/jpeg", size: buf.length },
    key,
    auth,
  );
  const put = await fetch(data.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: buf,
    signal: AbortSignal.timeout(40000),
  });
  requireOk(put.ok, "Image upload failed.");
  const uploadId = data.id || data.uploadId;
  requireOk(uploadId, "The upload did not return a media ID.");
  const done = await zernio(
    "media/uploads/" + uploadId + "/complete",
    "POST",
    {},
    undefined,
    auth,
  );
  return done.data?.url || data.url;
}
const mediaItem = (url) => {
  requireOk(
    url.startsWith("https://"),
    "Choose a hosted photo or upload a new image.",
  );
  return {
    type: /\.(mov|mp4|webm)(\?|$)/i.test(url) ? "video" : "image",
    url,
  };
};

// Everything that can be decided before the claim is saved. Photos are read
// here because the provider work runs outside the workspace transaction.
export async function prepareDelivery(c, p, readImage) {
  const fields = destinations(c, p);
  const media = [];
  for (const source of p.media)
    media.push(
      source.startsWith("/media/")
        ? { buf: await readImage(source) }
        : { url: mediaItem(source).url },
    );
  return {
    auth: await credentials("zernio"),
    media,
    body: { content: p.caption, ...fields, isDraft: false },
    uploads: p.id + "-media-" + p.revision + "-",
  };
}

// Ask for SDM's own reference. A filtered page can be empty while more
// remain, so only the end of the list proves that the post is not there.
export async function findDelivery(ref, auth) {
  const hits = [];
  let cursor;
  for (let page = 0; page < 40; page++) {
    const r = await zernio(
      "posts?limit=100&externalId=" +
        encodeURIComponent(ref) +
        (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
      "GET",
      undefined,
      undefined,
      auth,
    );
    requireOk(Array.isArray(r.data), "Zernio returned an unexpected result.");
    // Every row must carry the reference. Otherwise the filter was ignored,
    // and an empty match would say nothing about this post.
    requireOk(
      r.data.every((row) => row?.externalId === ref && row.id),
      "Zernio returned an unexpected result.",
    );
    hits.push(...r.data);
    cursor = r.pagination?.nextCursor;
    if (!cursor) {
      requireOk(
        !r.pagination?.hasMore,
        "Zernio returned an unexpected result.",
      );
      const copies = new Set(hits.map((h) => h.id)).size;
      return copies ? { kind: "found", row: hits[0], copies } : null;
    }
  }
  throw new Error("Zernio did not finish listing posts.");
}

const held =
  "Zernio didn’t confirm this post. SDM is holding it so it can’t be sent twice. Open it and choose Check Zernio.";
// A refusal is final: Zernio answered and created nothing. Timeouts, server
// errors and a request still running under the same key prove nothing.
const refused = (e) =>
  e.provider >= 400 &&
  e.provider < 500 &&
  e.provider !== 408 &&
  !(e.provider === 409 && e.code === "idempotency_conflict");

// A hold may be lifted minutes after the claim. Never create a post later
// than this, or a slow upload could overtake the operator's next attempt.
const sendWithin = 120000;

// Never throws. Runs after the claim is saved and reports what is proven.
export async function deliver(job, { ref, key, at }, pause = [1500, 4000]) {
  const { auth, media, body } = job;
  const existing = () => findDelivery(ref, auth);
  let request;
  try {
    const found = await existing();
    if (found) return found;
    const mediaItems = [];
    for (const [i, m] of media.entries())
      mediaItems.push(
        mediaItem(m.url || (await upload(m.buf, job.uploads + i, auth))),
      );
    // Scheduling may publish at once when an upload runs past the time.
    requireOk(
      Date.parse(body.scheduledFor) > Date.now() + 60000,
      "Choose a later time and approve again. The scheduled time is too close.",
      400,
    );
    requireOk(
      Date.now() - at < sendWithin,
      "The photos took too long to upload. Nothing was scheduled. Try again.",
      502,
    );
    request = { ...body, mediaItems, externalId: ref };
  } catch (e) {
    return {
      kind: "unsent",
      status: e.status || 502,
      message: e.status
        ? e.message
        : "Couldn’t reach Zernio. Nothing was scheduled. Try again.",
    };
  }
  let spent = false;
  try {
    const { data } = await zernio("posts", "POST", request, key, auth);
    if (data?.id) return { kind: "sent", row: data };
  } catch (e) {
    // An earlier request already used this key. Its post may exist or may
    // still be on its way, so look for it and hold this one if it is not there.
    spent = e.code === "idempotency_key_reused";
    if (!spent && refused(e))
      return {
        kind: "unsent",
        status: 502,
        message: e.message,
        spent: true,
      };
  }
  for (const ms of pause) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    try {
      const found = await existing();
      if (found) return found;
    } catch {
      // Keep the claim. An unreadable answer is not an absence.
    }
  }
  return { kind: "unknown", status: 502, message: held, spent };
}

// Decide a claim that was left open. Absence counts only after every
// request that could still be running has had time to finish.
export async function recheckDelivery(
  { dispatch, accounts },
  auth,
  wait,
  now = Date.now(),
) {
  try {
    const found = await findDelivery(dispatch.ref, auth);
    if (found) return found;
    // Another Zernio login, or a key for fewer profiles, would not list the
    // post either. Only a login that sees its accounts can prove absence.
    for (const id of accounts)
      await zernio(
        "accounts/" + encodeURIComponent(id),
        "GET",
        undefined,
        undefined,
        auth,
      );
  } catch (e) {
    if (e.provider === 404 || e.provider === 403)
      return {
        kind: "unknown",
        status: 409,
        message:
          "The connected Zernio login can’t see this post’s account, so SDM can’t tell. Reconnect the login that sent it, then check again.",
      };
    return {
      kind: "unknown",
      status: 502,
      message: "Couldn’t check Zernio. The post is still on hold. " + e.message,
    };
  }
  const left = Math.ceil((dispatch.at + wait - now) / 60000);
  return left > 0
    ? {
        kind: "unknown",
        status: 409,
        message:
          "Not in Zernio yet. A slow request may still arrive, so check again in " +
          left +
          (left === 1 ? " minute." : " minutes."),
      }
    : {
        kind: "absent",
        message:
          "Zernio never received this post. It’s approved and ready to schedule again.",
      };
}

// Changes to a post that already exists in Zernio. New posts use deliver().
export async function sendPost(c, p, action, old, readImage) {
  requireOk(old?.remote, "This post is not in Zernio.", 409);
  const path = "posts/" + old.id;
  const current = (await zernio(path)).data;
  requireOk(
    current &&
      current.platforms.every((a) => c.profiles.includes(a.profileId)) &&
      (!old.version || current.updatedAt === old.version),
    "This post changed in Zernio. Sync first.",
    409,
  );
  if (action === "delete") return zernio(path, "DELETE");
  const body = { content: p.caption };
  if (action === "schedule")
    Object.assign(body, destinations(c, p), { isDraft: false });
  else body.isDraft = true;
  if (
    old.localReview ||
    JSON.stringify(p.media) !== JSON.stringify(old.media)
  ) {
    body.mediaItems = [];
    for (const [index, source] of p.media.entries())
      body.mediaItems.push(
        mediaItem(
          source.startsWith("/media/")
            ? await upload(
                await readImage(source),
                p.id + "-media-" + p.revision + "-" + index,
              )
            : source,
        ),
      );
  }
  // Provider scheduling may publish immediately when an upload runs past the chosen time.
  if (action === "schedule")
    requireOk(
      Date.parse(body.scheduledFor) > Date.now() + 60000,
      "Choose a later time and approve again. The scheduled time is too close.",
    );
  const result = await zernio(
    path,
    "PATCH",
    body,
    p.id + "-" + action + "-" + (old.revision || 0),
  );
  requireOk(
    result.data?.id,
    "Check Zernio before trying again. We couldn’t confirm the change.",
  );
  return result.data;
}
