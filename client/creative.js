import { captionIssue } from "./brand.js";
import { calendarPosts, hasPlaceholder } from "./planning.js";

export const sizes = {
  square: { name: "Square", height: 1080, ratio: "1:1" },
  portrait: { name: "Portrait", height: 1350, ratio: "4:5" },
  story: { name: "Story", height: 1920, ratio: "9:16" },
};
export const layouts = {
  poster: "Poster",
  split: "Editorial",
  type: "Type only",
};
export const typefaces = {
  sans: '"Inter Variable", Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"Courier New", monospace',
};
export const defaultKit = {
  primary: "#183d38",
  accent: "#f8cc71",
  font: "sans",
  logo: "",
  limit: 0,
  revision: 0,
};

export function canDesign(c, agency, meta, post) {
  return !!(
    (agency || c.demo) &&
    !c.agencyOnly &&
    (!meta.readOnly || c.demo) &&
    (!post ||
      (!post.agencyOnly &&
        !post.remote &&
        post.status === "Draft" &&
        post.media.length < 10))
  );
}

// Do not fetch arbitrary provider URLs or another client's library to paint a canvas.
// Browser-only practice/portable workspaces also support embedded raster photos.
const ownImage = (src, embedded, temporary = false) =>
  typeof src === "string" &&
  ((temporary && src.startsWith("blob:")) ||
    /^\/media\/[0-9a-f-]+\.jpg$/.test(src) ||
    (embedded && /^data:image\/(?:jpeg|png|webp);base64,/.test(src)));
export function studioPhotos(c, embedded = false) {
  const candidates = [
    ...(c.library || []).filter((src) => ownImage(src, embedded, c.localDemo)),
  ];
  if (c.demo)
    for (const p of calendarPosts(c))
      for (const src of p.media || [])
        if (/^\/bakery\/[0-9]+\.webp$/.test(src)) candidates.push(src);
  return [...new Set(candidates)];
}

export const validColor = (color) =>
  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color);
export const validCeiling = (limit) =>
  Number.isSafeInteger(limit) && limit >= 0 && limit <= 1000000;
function requireKit(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { status });
}
export function validatedKit(c, kit, embedded = false) {
  requireKit(
    kit && typeof kit === "object" && !Array.isArray(kit),
    "Choose a valid visual identity.",
  );
  const { primary, accent, font, limit, logo, revision } = kit;
  requireKit(
    revision === (c.creativeKit?.revision || 0),
    "Brand kit changed. Reload before saving.",
    409,
  );
  for (const color of [primary, accent])
    requireKit(validColor(color), "Use six-digit hex colors.");
  requireKit(
    typeof font === "string" && Object.hasOwn(typefaces, font),
    "Choose an available typeface.",
  );
  requireKit(
    logo === "" ||
      (ownImage(logo, embedded, c.localDemo) && c.library?.includes(logo)),
    "Choose a logo uploaded to this client.",
  );
  requireKit(
    validCeiling(limit),
    "Use a whole number from 0 to 1,000,000 credits.",
  );
  return { primary, accent, font, logo, limit, revision: revision + 1 };
}

// Planning only. An operator-entered rate is NOT a provider quote or consent.
// This will never authorize a provider call, even if a request fits the ceiling.
export function creditPlan(unit, quantity, limit) {
  if (
    !/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(String(unit)) ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 10 ||
    !validCeiling(limit)
  )
    return null;
  const [whole, part = ""] = String(unit).split(".");
  const cost = (Number(whole) * 100 + Number(part.padEnd(2, "0"))) * quantity;
  if (cost === 0) return null;
  return { estimate: cost / 100, within: limit > 0 && cost <= limit * 100 };
}

export function graphicIssue(c, { headline, detail, cta, byline }) {
  if (!headline.trim()) return "Enter a headline to create the graphic.";
  for (const [name, value, limit] of [
    ["Headline", headline, 100],
    ["Supporting text", detail, 130],
    ["Call to action", cta, 42],
    ["Brand name", byline, 60],
  ]) {
    if ([...value].length > limit)
      return name + ": use up to " + limit + " characters.";
    if (hasPlaceholder(value))
      return "Replace bracketed placeholders before exporting.";
  }
  return captionIssue(c, [byline, headline, detail, cta].join(" "));
}

// A design only exports against the saved kit and current copy rules.
// This check applies to Studio metadata, not to arbitrary photo pixels.
export function validateGraphic(c, input) {
  requireKit(
    input &&
      ["headline", "byline", "cta", "detail"].every(
        (k) => typeof input[k] === "string",
      ),
    "Check the graphic details.",
  );
  requireKit(
    input.revision === (c.creativeKit?.revision || 0),
    "The brand kit changed. Refresh the preview and try again.",
    409,
  );
  const issue = graphicIssue(c, input);
  requireKit(!issue, issue);
}

export function initialDesign(c, post, sources) {
  const photo =
    post.media.find((src) => sources.includes(src)) ||
    sources.find((s) => s !== c.creativeKit?.logo) ||
    "";
  return {
    headline:
      post.caption.trim().split(/\n|(?<=[.!?])\s/u)[0] ||
      c.services?.split(/[,\n]/)[0]?.trim() ||
      c.name,
    detail: "",
    cta: c.preferredCta || "",
    byline: c.name,
    photo,
    layout: photo ? "poster" : "type",
    size: "square",
    position: 50,
    reverse: false,
  };
}
export function graphicMedia(media, url, replace) {
  if (!url || media.includes(url))
    throw Error("This graphic is already attached.");
  if (replace && media.includes(replace))
    return media.map((src) => (src === replace ? url : src));
  if (media.length >= 10) throw Error("Use up to 10 attachments.");
  return [...media, url];
}
