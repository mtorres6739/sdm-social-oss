import { normalized } from "./brand.js";
// Standard posts only. Deliberately conservative defaults for unknown tiers.
// Source: docs.zernio.com/platforms/{slug}/{posts,media}.md (see wiki).
// We support stills OR a single MP4, never a mixed carousel.
export const networkRules = {
  instagram: {
    name: "Instagram",
    limit: 2200,
    photos: 10,
    mb: 8,
    required: true,
    clip: [3, 900],
    tags: 5,
    tip: "Lead with a visual hook. Feed photos: 9:16 to 1.91:1. For Reels, aim for 1080 × 1920 at 30 fps.",
  },
  facebook: {
    name: "Facebook",
    limit: 15000,
    photos: 10,
    mb: 10,
    clip: [1, 14400],
    tip: "Add local context and a question. Use a feed video or a photo set.",
  },
  linkedin: {
    name: "LinkedIn",
    limit: 3000,
    photos: 10,
    mb: 8,
    min: [552, 276],
    clip: [3, 600],
    tip: "Open with a professional insight. Photos at least 552 × 276. Use a short native video.",
  },
  twitter: {
    name: "X",
    limit: 280,
    photos: 4,
    mb: 5,
    min: [4, 4],
    clip: [0.5, 140],
    tip: "Make one concise point. Check weighted links and emoji on X.",
  },
  threads: {
    name: "Threads",
    limit: 500,
    photos: 10,
    mb: 8,
    clip: [1, 300],
    tags: 1,
    tip: "Start a conversation. Use a single topic tag.",
  },
  googlebusiness: {
    name: "Google Business",
    limit: 1500,
    photos: 1,
    mb: 5,
    min: [400, 300],
    tip: "Name the service and area. One photo at least 400 × 300; no video.",
  },
  tiktok: {
    name: "TikTok",
    limit: 2200,
    photos: 10,
    mb: 20,
    required: true,
    clip: [3, 600],
    tip: "Hook viewers immediately. Vertical 9:16 works best. Check privacy and creator permissions.",
  },
  pinterest: {
    name: "Pinterest",
    limit: 500,
    photos: 1,
    mb: 32,
    required: true,
    min: [100, 100],
    clip: [4, 900],
    tip: "Use search terms and a 2:3 image, ideally 1000 × 1500. Confirm the board.",
  },
  youtube: {
    name: "YouTube",
    limit: 5000,
    photos: 0,
    required: true,
    clip: [1, 900],
    tip: "Write a searchable description. Video only. Confirm title, audience and visibility.",
  },
  bluesky: {
    name: "Bluesky",
    limit: 300,
    photos: 4,
    mb: 1,
    clip: [1, 180],
    tip: "Keep the post self-contained. Use images up to 1 MB. Video requires verified email.",
  },
  snapchat: {
    name: "Snapchat",
    limit: 160,
    photos: 1,
    mb: 20,
    required: true,
    clip: [5, 60],
    tip: "One 9:16 visual. Saved Story photo title: 45 characters. Spotlight video: 160.",
  },
};
export const ruleFor = (key) =>
  Object.hasOwn(networkRules, key) ? networkRules[key] : null;
export function networkNames(c, p) {
  return [
    ...new Set(
      (p.accounts || [])
        .map((id) => c.accounts.find((a) => a.id === id)?.platform)
        .filter(Boolean),
    ),
  ];
}
const tag = /#([\p{L}\p{N}\p{M}_]+)/gu;
export function contentParts(caption) {
  const text = normalized(caption).replace(/\p{Cf}/gu, "");
  return {
    body: text.replace(tag, "").replace(/[^\p{L}\p{N}\p{M}]/gu, ""),
    tags: Array.from(text.matchAll(tag), (m) => m[1]),
  };
}
export const movie = (src) =>
  /\.(mp4|mov|webm)(?:[?#]|$)|^data:video\//i.test(src);
export const localAsset = (src) =>
  /^\/media\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|mp4)$/.test(
    src,
  );
export function assetInfo(c, src) {
  if (c.demo && /^\/bakery\/\d+\.webp$/.test(src))
    return { type: "image", digest: src };
  return c.library?.includes(src) ? c.assetInfo?.[src] : null;
}
const graphemes =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "grapheme" })
    : null;
export function captionSize(text, platform) {
  if (platform === "bluesky" && graphemes)
    return Array.from(graphemes.segment(text)).length;
  if (platform === "twitter") {
    let count = 0;
    for (const ch of text
      .normalize("NFC")
      .replace(/https?:\/\/\S+/giu, "a".repeat(23))) {
      const n = ch.codePointAt(0);
      count +=
        n <= 4351 ||
        (n >= 8192 && n <= 8205) ||
        (n >= 8208 && n <= 8223) ||
        (n >= 8242 && n <= 8247)
          ? 1
          : 2;
    }
    return count;
  }
  return Array.from(text).length;
}
export function checkNetwork(c, p, key) {
  if (typeof p.caption !== "string" || !Array.isArray(p.media ?? []))
    return ["Check post details."];
  const rule = ruleFor(key);
  if (!rule) return ["No supported publishing profile for this network."];
  const errors = [],
    { tags } = contentParts(p.caption),
    size = captionSize(p.caption, key);
  if (size > rule.limit)
    errors.push("Shorten the caption by " + (size - rule.limit) + " units.");
  if (key === "bluesky" && new TextEncoder().encode(p.caption).length > 3000)
    errors.push("Keep the UTF-8 caption within 3,000 bytes.");
  if (rule.tags && tags.length > rule.tags)
    errors.push(
      "Use at most " +
        rule.tags +
        " hashtag" +
        (rule.tags === 1 ? "" : "s") +
        ".",
    );
  const media = p.media || [],
    info = media.map((s) => assetInfo(c, s));
  const videos = media.filter(
    (s, i) => info[i]?.type === "video" || movie(s),
  ).length;
  if (key === "snapchat" && media.length && !videos && size > 45)
    errors.push("Shorten the Saved Story photo title to 45 characters.");
  if (rule.required && !media.length)
    errors.push(rule.photos ? "Add a photo or video." : "Add a video.");
  if (videos && (!rule.clip || media.length !== 1))
    errors.push(
      rule.clip
        ? "Use one video without other attachments."
        : "Video isn’t supported here.",
    );
  if (media.length - videos > rule.photos)
    errors.push(
      rule.photos
        ? "Use up to " + rule.photos + " photos."
        : "Use video instead of photos.",
    );
  for (const [i, item] of info.entries()) {
    if (!item?.digest) {
      errors.push(
        "Attachment " + (i + 1) + ": replace with a verified library upload.",
      );
      continue;
    }
    const { width: w, height: h, duration: s, bytes } = item;
    const ratio = w / h;
    if (item.type === "video") {
      if (
        rule.clip &&
        (!Number.isFinite(s) || s < rule.clip[0] || s > rule.clip[1])
      )
        errors.push(
          "Use a video between " +
            rule.clip[0] +
            " and " +
            rule.clip[1] +
            " seconds.",
        );
      if (key === "twitter") {
        if (w < 32 || h < 32 || w > 1920 || h > 1200)
          errors.push("Use X video between 32 × 32 and 1920 × 1200.");
        if (ratio < 1 / 3 || ratio > 3)
          errors.push("Use X video between 1:3 and 3:1.");
        if (item.fps > 60.01) errors.push("Use 60 fps or less.");
      }
      if (key === "linkedin") {
        if (w < 256 || w > 4096 || h < 144 || h > 2304)
          errors.push("Use LinkedIn video between 256 × 144 and 4096 × 2304.");
        if (item.fps < 9.99 || item.fps > 60.01) errors.push("Use 10–60 fps.");
      }
      if (key === "snapchat" && (w < 540 || h < 960))
        errors.push("Video must be at least 540 × 960.");
      if (key === "instagram" && Math.abs(ratio - 9 / 16) > 0.01)
        errors.push("Use a 9:16 Reel.");
      if (key === "linkedin" && (ratio < 1 / 2.4 || ratio > 2.4))
        errors.push("Video ratio must be between 1:2.4 and 2.4:1.");
    } else {
      if (rule.mb && bytes > rule.mb * 1e6)
        errors.push("Photo " + (i + 1) + ": keep under " + rule.mb + " MB.");
      if (rule.min && (w < rule.min[0] || h < rule.min[1]))
        errors.push(
          "Photo " + (i + 1) + ": use at least " + rule.min.join(" × ") + ".",
        );
      if (key === "instagram" && (ratio < 9 / 16 - 0.001 || ratio > 1.911))
        errors.push("Photo " + (i + 1) + ": crop to 9:16 through 1.91:1.");
    }
    if (key === "snapchat" && Math.abs(ratio - 9 / 16) > 0.01)
      errors.push("Use a vertical 9:16 asset.");
  }
  return [...new Set(errors)];
}
// Compare every pair, not just adjacent tabs. A hashtag-only change,
// rearranged carousel or renamed upload is not a new creative.
export function editionIssues(c, rows) {
  const parts = rows.map((p) => ({
    ...contentParts(p.caption),
    keys: (p.media || []).map((src) => assetInfo(c, src)?.digest || src),
  }));
  return rows.map((p, i) => {
    const a = parts[i],
      issues = [];
    if (!a.body) issues.push("Write a caption beyond hashtags.");
    if (a.keys.length !== new Set(a.keys).size)
      issues.push("Remove duplicate attachments.");
    for (const [j, b] of parts.entries()) {
      if (i === j) continue;
      const other = ruleFor(rows[j].platform)?.name || "another version";
      if (a.body && a.body === b.body)
        issues.push("Write a different caption from " + other + ".");
      const overlap = [...new Set(a.tags.filter((t) => b.tags.includes(t)))];
      if (overlap.length)
        issues.push("Shared with " + other + ": #" + overlap.join(" #"));
      if (a.keys.some((k) => b.keys.includes(k)))
        issues.push("Use different media from " + other + ".");
    }
    if (
      p.media?.length &&
      rows.some(
        (peer, j) =>
          i !== j && peer.media?.some((src) => !assetInfo(c, src)?.digest),
      )
    )
      issues.push(
        "Check the unverified media on another platform before reusing attachments.",
      );
    return [...issues, ...checkNetwork(c, p, p.platform)];
  });
}
// A group added from an unlinked booking keeps an explicit reference to the
// booking. Do not treat its unverified CDN links as reusable attachments.
// Existing linked siblings still participate in the full media comparison.
export function familyIssues(c, rows, sourcePost) {
  if (!sourcePost) return editionIssues(c, rows);
  const origins = c.posts.filter((p) => p.id === sourcePost);
  const [origin] = origins;
  if (
    origins.length !== 1 ||
    origin.agencyOnly ||
    !origin.accounts?.length ||
    origin.accounts.some(
      (id) =>
        c.accounts.filter((a) => a.id === id && ruleFor(a.platform)).length !==
        1,
    )
  )
    return rows.map(() => ["Check the original post and its destinations."]);
  const networks = networkNames(c, origin);
  const reference = {
    caption: origin.caption,
    platform: networks[0],
    media: (origin.media || []).filter(localAsset),
  };
  const errors = editionIssues(c, [...rows, reference]).slice(0, rows.length);
  rows.forEach((row, i) => {
    if (networks.includes(row.platform))
      errors[i].push("Already on the original post.");
  });
  return errors;
}
export const additionsFor = (c, p) =>
  p?.id && !p.edition
    ? c.posts.filter((r) => r.sourcePost === p.id && !r.agencyOnly)
    : [];
export function editionIssue(c, p) {
  if (!p.accounts?.length) return "Choose a connected account before review.";
  if (!Array.isArray(p.accounts) || !Array.isArray(p.media ?? []))
    return "Check post details.";
  if (
    p.accounts.some((id) => c.accounts.filter((a) => a.id === id).length !== 1)
  )
    return "Check platform assignments.";
  const names = networkNames(c, p);
  if (names.length > 1) return "Choose separate versions for each platform.";
  if (p.accounts.some((id) => !c.accounts.find((a) => a.id === id)?.platform))
    return "Check platform assignments.";
  if (
    p.accounts.some(
      (id) => c.accounts.find((a) => a.id === id)?.status !== "connected",
    )
  )
    return "Choose connected accounts before review.";
  if (!p.edition) {
    const additions = additionsFor(c, p);
    if (!additions.length) return checkNetwork(c, p, names[0])[0] || "";
    if (additions.some((r) => r.editionPlatform === names[0]))
      return "Already assigned to another platform version.";
    return (
      editionIssues(c, [
        { ...p, platform: names[0] },
        ...additions.map((r) => ({ ...r, platform: r.editionPlatform })),
      ])[0][0] || ""
    );
  }
  if (
    names.length !== 1 ||
    names[0] !== p.editionPlatform ||
    p.accounts.some(
      (id) => !c.accounts.some((a) => a.id === id && a.status === "connected"),
    )
  )
    return "Edit platforms to choose connected accounts on the original network.";
  const siblings = c.posts.filter(
    (other) => other.edition === p.edition && other.id !== p.id,
  );
  const rows = [p, ...siblings].map((x) => ({
    ...x,
    platform: x.editionPlatform,
  }));
  if (siblings.some((x) => x.editionPlatform === p.editionPlatform))
    return "Check duplicate platform versions.";
  return familyIssues(c, rows, p.sourcePost)[0][0] || "";
}
// These need options this app doesn’t collect yet, such as a Pinterest board.
export const planOnly = ["tiktok", "snapchat", "pinterest", "youtube"];
export function publishIssue(c, p) {
  if (p.dispatch || p.sending)
    return "Waiting for Zernio to confirm the last attempt.";
  const networks = networkNames(c, p);
  if (networks.length > 1)
    return "Create distinct platform versions before scheduling.";
  if (!networks.length)
    return editionIssue(c, p) || "Check platform assignments.";
  const key = networks[0],
    issue = editionIssue(c, p);
  if (issue) return issue;
  if (p.media?.some(movie))
    return "Video is available for editing and review only. Live upload is not enabled.";
  if (planOnly.includes(key))
    return "Finish this network’s publishing options in Zernio.";
  return "";
}
