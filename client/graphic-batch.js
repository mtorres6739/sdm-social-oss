import { localSlot, calendarPosts } from "./planning.js";
import { editionIssue } from "./network-rules.js";
import {
  canDesign,
  initialDesign,
  graphicMedia,
  validateGraphic,
  defaultKit,
} from "./creative.js";

export const batchLimit = 31;

export function designChoices(design, kit) {
  const alternate = kit.primary.toLowerCase() !== kit.accent.toLowerCase();
  const options = design.photo ? ["poster", "split", "type"] : ["type"];
  const designs = options.map((layout) => ({ ...design, layout }));
  if (alternate && !design.photo)
    designs.push({ ...design, layout: "type", reverse: !design.reverse });
  return designs;
}

function eligible(c, p, month) {
  return (
    !!p?.id &&
    Array.isArray(p.media) &&
    canDesign(c, true, {}, p) &&
    !!localSlot(p.when, c.zone) &&
    p.when.slice(0, 7) === month
  );
}
export function draftMonth(c, month) {
  return calendarPosts(c)
    .filter((p) => eligible(c, p, month))
    .sort((a, b) => a.when.localeCompare(b.when));
}
export function targetFor(post, month) {
  return {
    id: post.id,
    revision: post.revision ?? 0,
    version: post.version,
    month,
  };
}

// Rotate photos without using a logo or pulling provider media into a canvas.
export function planGraphics(c, posts, month, sources, size) {
  const previous = new Set(
    c.batchOutputs ||
      c.graphicReceipts?.map((receipt) => receiptUrl(c, receipt)),
  );
  const photos = sources.filter(
    (src) => src !== c.creativeKit?.logo && !previous.has(src),
  );
  let next = 0;
  return posts.map((post, index) => {
    const attached = post.media.find((src) => photos.includes(src));
    const photo = attached || photos[next++ % Math.max(1, photos.length)] || "";
    const design = initialDesign(c, post, photo ? [photo] : []);
    design.size = size;
    design.layout = photo ? (index % 2 ? "split" : "poster") : "type";
    design.reverse = !photo && index % 2 === 1;
    return { target: targetFor(post, month), design };
  });
}
export function batchMetadata(c, { target, design }) {
  const { headline, detail, byline, cta } = design;
  return {
    batch: target,
    revision: (c.creativeKit || defaultKit).revision,
    headline,
    detail,
    byline,
    cta,
  };
}
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { status });
}
function checkTarget(c, target, month) {
  const p = c.posts.find((post) => post.id === target?.id);
  check(
    typeof month === "string" &&
      /^\d{4}-\d{2}$/.test(month) &&
      target?.month === month &&
      eligible(c, p, month) &&
      target.revision === (p.revision ?? 0) &&
      target.version === p.version,
    "Draft changed or is no longer eligible. Reopen the month.",
    409,
  );
  return p;
}
// Store only bounded metadata alongside the existing library. Never trust an
// attachment request to describe the copy or the post a render belongs to.
export function batchReceipt(c, graphic) {
  validateGraphic(c, graphic);
  const { batch, revision, headline, detail, byline, cta } = graphic;
  const post = checkTarget(c, batch, batch?.month);
  return {
    batch: targetFor(post, batch.month),
    revision,
    headline,
    detail,
    byline,
    cta,
  };
}
export function recordedGraphic(c, key) {
  const saved = c.graphicReceipts?.find((x) => x.key === key);
  return saved && c.library?.includes(saved.url) ? saved.url : null;
}
// Portable library entries are immutable and prepended. Count from the tail
// instead of copying an entire embedded JPEG into every receipt.
function receiptUrl(c, receipt) {
  return receipt.url ?? c.library?.at(-receipt.position);
}
export function recordGraphic(c, receipt, key, url) {
  if (!receipt) return;
  const ref = key
    ? { key, url }
    : { position: c.library.length - c.library.indexOf(url) };
  const prior = (c.graphicReceipts || []).filter(
    (r) => !(r.batch.id === receipt.batch.id && receiptUrl(c, r) === url),
  );
  c.graphicReceipts = [{ ...receipt, ...ref }, ...prior].slice(0, 1000);
}
export function attachGraphics(c, input) {
  const rows = input?.rows;
  check(
    Array.isArray(rows) && rows.length >= 1 && rows.length <= batchLimit,
    "Select 1–31 saved graphics.",
  );
  const changed = new Map();
  for (const [i, row] of rows.entries()) {
    try {
      const receipt = c.graphicReceipts?.find(
        (x) => x.batch.id === row?.id && receiptUrl(c, x) === row.url,
      );
      check(
        receipt && c.library?.includes(row.url),
        "Use a graphic saved for this draft.",
      );
      const post = checkTarget(c, receipt.batch, input.month);
      validateGraphic(c, receipt);
      check(!changed.has(post.id), "Select each draft only once.");
      check(!post.media.includes(row.url), "Graphic already attached.", 409);
      changed.set(post.id, {
        ...post,
        media: graphicMedia(post.media, row.url),
        revision: (post.revision ?? 0) + 1,
      });
    } catch (e) {
      throw Object.assign(Error("Graphic " + (i + 1) + ": " + e.message), {
        status: e.status || 400,
      });
    }
  }
  const posts = c.posts.map((p) => changed.get(p.id) || p);
  for (const post of changed.values())
    if (post.edition) {
      const issue = editionIssue({ ...c, posts }, post);
      check(!issue, issue, 409);
    }
  return posts;
}
