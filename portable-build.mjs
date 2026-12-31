import fs from "node:fs";
import { Script } from "node:vm";
import { gzipSync } from "node:zlib";
import { initial } from "./initial.js";
import { refreshMatches } from "./profile-matches.js";
import { sampleDemo } from "./demo.js";
import { agencyBranding } from "./branding.js";
import { writingFields } from "./client/brand.js";
import { forAgencyOnly } from "./client/summary.js";

const agency = process.argv.includes("--agency");
const read = (path) => fs.readFileSync(path, "utf8");
const json = (name) => JSON.parse(read("private/" + name + ".json"));
const uri = (path, type) =>
  "data:" +
  type +
  ";base64," +
  fs.readFileSync("dist" + path).toString("base64");
const assets = { "/mark.svg": uri("/mark.svg", "image/svg+xml") };

// Keep credentials, invitations and original identifiers out of the file.
function safeMedia(url) {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      [...u.searchParams.keys()].every((k) =>
        ["crop", "cs", "fit", "fm", "ixid", "ixlib", "q", "w"].includes(k),
      )
    );
  } catch {
    return false;
  }
}
const channel = ({ displayName, platform, status }, i) => ({
  id: "zu" + i,
  displayName,
  platform,
  status,
});
function snapshot(c, i) {
  const {
    name,
    zone,
    agencyOnly,
    industry,
    about,
    services,
    google,
    googleLocations,
    website,
    voice,
    ideas,
  } = c;
  const accounts = c.accounts.map((a, n) => ({
    ...channel(a, n),
    id: "a" + n,
    profileId: true,
  }));
  const ids = new Map(c.accounts.map((a, n) => [a.id, accounts[n].id]));
  const posts = c.posts.map((p, n) => ({
    id: "p" + n,
    status: p.status,
    remote: true,
    when: p.when,
    caption: p.caption,
    media: p.media.filter(safeMedia),
    agencyOnly: forAgencyOnly(c, p),
    historicalChannels: p.historicalChannels,
    accounts: p.accounts.map((id, j) => ids.get(id) || "inactive" + j),
  }));
  const guide = Object.fromEntries(writingFields.map(([key]) => [key, c[key]]));
  return {
    id: "c" + i,
    name,
    zone,
    agencyOnly,
    matchState: c.matchState,
    industry,
    about,
    services,
    google,
    googleLocations,
    ...guide,
    website,
    voice,
    ideas,
    accounts,
    posts,
    zuAccounts: c.zuAccounts?.map(channel),
    profiles: c.profiles.map((_, n) => "profile" + n),
    workspace: !!c.workspace,
  };
}

let data;
if (agency) {
  const seed = json("import");
  // Resolve holds before replacing real IDs with per-client display IDs.
  const db = refreshMatches(initial(seed, json("brands"), json));
  const clients = db.clients.filter((c) => !c.demo).map(snapshot);
  if (
    !clients.length ||
    clients.flatMap((c) => c.posts).length !== seed.postCount
  )
    throw Error("Incomplete agency import.");
  const branding = agencyBranding();
  const selected = clients.find(
    (c) => branding.homeClient && c.name === branding.homeClient,
  )?.id;
  data = {
    clients,
    selected,
    branding,
    assets,
    page: "Dashboard",
    postsSyncedAt: db.postsSyncedAt,
    syncedAt: seed.historyImportedAt || db.syncedAt,
  };
} else {
  const demo = sampleDemo();
  for (const p of demo.posts)
    for (const path of p.media) assets[path] ??= uri(path, "image/webp");
  data = { clients: [demo], page: "Calendar", demo: true, assets };
}

// Inline only the calendar, never the online sign-in page.
function app(ext) {
  const files = fs.globSync("dist/assets/app-*." + ext);
  if (files.length !== 1) throw Error("Run npm run build first.");
  return read(files[0]);
}
const styles = app("css").replace(/@font-face\{[^}]+\}/g, (rule) =>
  rule.includes("inter-latin-wght-")
    ? rule.replace(/\/assets\/[^)"]+\.woff2/g, (path) =>
        uri(path, "font/woff2"),
      )
    : "",
);
const raw = JSON.stringify(data).replaceAll("<", "\\u003c");
const payload = agency ? gzipSync(raw, { level: 9 }).toString("base64") : raw;
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow">
<title>SDM Social · ${agency ? "Private agency copy" : "Practice workspace"}</title>
<link rel="icon" href="${assets["/mark.svg"]}">
<style>${styles}</style><body style="margin:0"><div id="root">Opening SDM Social…</div>
<script id="sdm-data" type="application/json">${payload}</script>
<script>(async()=>{
// Keep the loader's identifiers out of the minified application's scope.
{
const el=document.getElementById("sdm-data");
if(!el.textContent.startsWith("{")){
  const bytes=Uint8Array.from(atob(el.textContent),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  el.textContent=await new Response(stream).text();
}
}
${app("js").replace(/<\/script/gi, "<\\/script")}
})().catch(()=>document.getElementById("root").textContent="Open in a current browser.")</script></body></html>`;
// Validate the actual classic script without running it. A new shared Vite
// chunk can silently add a module import that a self-contained file can't load.
new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
const path = agency ? "private/SDM-Social.html" : "index.html";
fs.writeFileSync(path, html, { mode: agency ? 0o600 : 0o644 });
console.log(path, data.clients.flatMap((c) => c.posts).length, "posts");
