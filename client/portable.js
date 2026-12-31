import { brandPatch, captionIssue } from "./brand.js";
import { validatedKit, validateGraphic } from "./creative.js";
import {
  batchReceipt,
  recordGraphic,
  attachGraphics,
} from "./graphic-batch.js";
import { reviewSnapshot, reportDecision } from "./report-cycle.js";
import { clientBrief } from "./brief.js";
import { clientSummary } from "./summary.js";
import { moveDates } from "./calendar-moves.js";
import { captionMax, captionLengthIssue } from "./post-tools.js";
import { monthlyConflict, readiness, reviewIssue } from "./planning.js";
import { saveAdditions, afterDeletion } from "./network-additions.js";
import { savedEditions } from "./editions.js";
import { editionIssue, publishIssue } from "./network-rules.js";

const payload = document.getElementById("sdm-data");
export const portable = payload ? JSON.parse(payload.textContent) : null;
export const asset = (path) => portable?.assets?.[path] || path;

export function downloadCopy() {
  // Rebuild the file from the original app, never the rendered client HTML.
  const html = document.documentElement.cloneNode(true);
  html.querySelector("#root").replaceChildren();
  html.querySelector("#sdm-data").textContent = JSON.stringify(
    portable,
  ).replaceAll("<", "\\u003c");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["<!doctype html>", html.outerHTML], { type: "text/html" }),
  );
  link.download =
    "SDM-Social-" + new Date().toISOString().slice(0, 10) + ".html";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
async function readPhoto(file, temporary) {
  if (
    !file ||
    !["image/png", "image/webp", "image/jpeg"].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error("Choose a JPG, PNG or WebP file under 12 MB.");
  const decoded = await createImageBitmap(file).catch(() => {
    throw Error("Could not decode this photo.");
  });
  const pixels = decoded.width * decoded.height;
  decoded.close();
  if (!pixels || pixels > 40000000)
    throw Error("Choose an image under 40 megapixels.");
  // Practice lives only in this tab. Its CSP allows blob: images, not data:.
  // Standalone files must embed the actual bytes to survive Save a copy.
  if (temporary) return URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error("Could not open photo."));
    reader.readAsDataURL(file);
  });
}

function edit(c, action, input) {
  const old = input.id && c.posts.find((row) => row.id === input.id);
  if (
    input.id &&
    (!old ||
      c.posts.filter((p) => p.id === input.id).length !== 1 ||
      old.version !== input.version ||
      old.revision !== input.revision)
  )
    throw Error("Open the latest version of this post.");
  if (
    old?.agencyOnly ||
    (old?.remote && ["delete", "unschedule"].includes(action))
  )
    throw Error("Manage live posts in the connected app.");
  if (
    old &&
    (["Published", "Publishing", "Partial", "Failed", "Cancelled"].includes(
      old.status,
    ) ||
      (old.status === "Scheduled" &&
        !["delete", "unschedule"].includes(action)))
  )
    throw Error("This version is locked.");
  if (action === "delete") {
    c.posts = afterDeletion(c, old);
    return;
  }
  const status = {
    draft: "Draft",
    review: "In review",
    approve: "Approved",
    revise: "Changes requested",
    unschedule: "Draft",
    schedule: "Scheduled",
  }[action];
  if (!status || (action === "schedule" && !c.demo))
    throw Error("This action needs the connected app.");
  if (action === "schedule") {
    if (old?.status !== "Approved")
      throw Error("Approve this version before scheduling.");
    input = old;
    const issue = publishIssue(c, old);
    if (issue) throw Error(issue);
    const { needsTime, needsChannel } = readiness(c, old);
    if (needsTime || needsChannel)
      throw Error("Choose a future time and connected accounts.");
  }
  // References are authoritative workspace metadata, never caller fields.
  const { sourcePost, ...fields } = input;
  input = old?.sourcePost ? { ...fields, sourcePost: old.sourcePost } : fields;
  if (["review", "approve", "schedule"].includes(action)) {
    const issue =
      captionIssue(c, input.caption) ||
      editionIssue(c, input) ||
      (old?.monthlyPlan && reviewIssue(c, input));
    if (issue) throw Error(issue);
  }
  if (!old?.edition) {
    const { edition, editionPlatform, ...ordinary } = input;
    input = ordinary;
  }
  if (old?.edition) {
    input = {
      ...input,
      edition: old.edition,
      editionPlatform: old.editionPlatform,
    };
    const issue = editionIssue(c, input);
    if (issue) throw Error(issue);
  }
  if (!input.caption?.trim()) throw Error("Add post text first.");
  if (input.caption.length > captionMax) throw Error(captionLengthIssue);
  c.posts = c.posts.filter((row) => row !== old);
  c.posts.unshift({
    ...input,
    ...(old?.monthlyPlan ? { monthlyPlan: true } : {}),
    id: old?.id || "copy-" + crypto.randomUUID(),
    when: action === "unschedule" ? "" : input.when || "",
    media: input.media || [],
    accounts: input.accounts || [],
    note: action === "approve" ? "" : input.note,
    status,
    reviewRequestedAt:
      action === "review" ? new Date().toISOString() : undefined,
    revision: (old?.revision || 0) + 1,
  });
}

// A private copy can review its own clearly marked offline reports. Keep
// decisions and exact comparisons in this tab only, never in Save a copy.
const offlineReviews = new WeakMap();
function localReviews(workspace) {
  if (!offlineReviews.has(workspace)) {
    // Opaque per-copy equality tokens: do not return the report or profile
    // identifiers in the revision, even inside a standalone preview.
    const tokens = new Map();
    offlineReviews.set(workspace, {
      receipts: [],
      options: {
        offline: true,
        digest(value) {
          if (!tokens.has(value)) tokens.set(value, crypto.randomUUID());
          return tokens.get(value);
        },
      },
    });
  }
  return offlineReviews.get(workspace);
}
// Private file mode uses no live API, provider credentials or persistent browser storage.
export async function portableRequest(path, body = {}, workspace = portable) {
  const { clients, syncedAt } = workspace;
  if (path === "/api/clients")
    return {
      agency: true,
      branding: workspace.branding,
      preview: true,
      login: false,
      connected: { zuops: false, zernio: false },
      modes: {},
      syncedAt,
      clients: clients.map(({ name, id, demo, workspace, profiles }) => ({
        name,
        id,
        demo,
        workspace: !!workspace,
        zernio: !!profiles.length,
      })),
    };
  if (
    path.startsWith("/api/agency/brief/") ||
    (path.startsWith("/api/client/") && path.includes("?"))
  ) {
    if (workspace.demo)
      throw Object.assign(Error("Agency access required."), { status: 403 });
    const open = path.match(/^\/api\/client\/([^/?]+)\?briefDays=(7|14|30)$/);
    const route =
      open || path.match(/^\/api\/agency\/brief\/([^/?]+)\/(7|14|30)$/);
    if (!route) throw Error("Invalid brief request.");
    const id = decodeURIComponent(route[1]);
    const brief = clientBrief(workspace, id, route[2]);
    if (!open) return brief;
    return brief.blocked
      ? { brief }
      : { brief, client: structuredClone(clients.find((c) => c.id === id)) };
  }
  if (
    path.startsWith("/api/agency/analytics/") ||
    path.startsWith("/api/agency/reports/")
  ) {
    if (workspace.demo)
      throw Object.assign(Error("Agency access required."), { status: 403 });
    const session = localReviews(workspace);
    const offlineOptions = session.options;
    const db = { ...workspace, reportReviews: session.receipts };
    if (path.startsWith("/api/agency/reports/")) {
      const parts = path.match(/^\/api\/agency\/reports\/([^/?]+)\/([^/?]+)$/);
      if (!parts) throw Error("Invalid report request.");
      const result = reportDecision(
        db,
        parts[1],
        decodeURIComponent(parts[2]),
        body,
        offlineOptions,
      );
      if (!result.next) return result;
      session.receipts = result.next.reportReviews;
      return result.snapshot;
    }
    const [route, query] = path.split("?");
    const ids = new URLSearchParams(query).getAll("client");
    return reviewSnapshot(
      db,
      route.split("/").at(-1),
      ids.length > 1 ? null : ids[0],
      offlineOptions,
    );
  }
  if (path === "/api/agency/clients") return clientSummary(clients);
  const [, , resource, id] = path.split("/");
  const c = clients.find((row) => row.id === id);
  if (!c) throw Error("Open the connected app for this action.");
  if (resource === "client") return structuredClone(c);
  if (c.agencyOnly) throw Error("This archive is read-only.");
  if (c.matchState && c.matchState !== "confirmed")
    throw Error("Resolve profile ownership in the connected app first.");
  if (resource === "media") {
    let receipt;
    if (body.has("graphic")) {
      const graphic = JSON.parse(body.get("graphic"));
      if (graphic?.batch !== undefined) receipt = batchReceipt(c, graphic);
      else validateGraphic(c, graphic);
    }
    const file = body.get("image");
    const url = await readPhoto(file, c.localDemo);
    const bitmap = await createImageBitmap(file);
    const digest = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const info = {
      width: bitmap.width,
      height: bitmap.height,
      bytes: file.size,
      type: "image",
      digest,
    };
    bitmap.close();
    c.assetInfo = { ...c.assetInfo, [url]: info };
    if (receipt) batchReceipt(c, receipt);
    if (!c.library?.includes(url)) c.library = [url, ...(c.library || [])];
    recordGraphic(c, receipt, null, url);
    return { url, info };
  }
  if (resource !== "change")
    throw Error("Open the connected app for this action.");
  const { action, input } = body;
  if (action === "brand") {
    const patch = brandPatch(input, true);
    if (Object.hasOwn(input, "creativeKit"))
      patch.creativeKit = validatedKit(c, input.creativeKit, true);
    Object.assign(c, patch);
  } else if (action === "attach-graphics") {
    c.posts = attachGraphics(c, input);
  } else if (action === "move-dates") {
    c.posts = moveDates(c, input?.rows);
  } else if (action === "add-networks" && c.demo) {
    c.posts = saveAdditions(c, input, () => crypto.randomUUID());
  } else if (action === "editions") {
    c.posts = savedEditions(c, input, () => crypto.randomUUID());
  } else if (action === "import") {
    if (input.rows.some((row) => !row.caption?.trim()))
      throw Error("Fill in each caption.");
    if (input.rows.some((row) => row.caption.length > captionMax))
      throw Error(captionLengthIssue);
    const review = input.review === true;
    if (review) {
      for (const [i, row] of input.rows.entries()) {
        const issue = captionIssue(c, row.caption) || editionIssue(c, row);
        if (issue) throw Error(`Post ${i + 1}: ${issue}`);
      }
    }
    const monthly = input.monthly !== undefined;
    if (monthly) {
      if (!input.monthly || input.rows.some((row) => row.id))
        throw Error("Choose a new monthly plan.");
      const conflict = monthlyConflict(c, input.monthly, input.rows, review);
      if (conflict) throw Error(conflict);
    }
    const staged = { ...c };
    for (const row of [...input.rows].reverse())
      edit(
        staged,
        review ? "review" : "draft",
        monthly ? { ...row, monthlyPlan: true } : row,
      );
    c.posts = staged.posts;
  } else edit(c, action, input);
  return structuredClone(c);
}
