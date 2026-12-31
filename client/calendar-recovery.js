import { reportDay } from "./analytics.js";

// The agency-only projection is aligned to the saved post order. Do not
// feed these preview rows back to planning, reviews or publishing.
export function previewPosts(c) {
  const sources = c.calendarCheck?.sources;
  if (!Array.isArray(sources) || sources.length !== c.posts.length) return [];
  return c.posts.flatMap((p, i) =>
    !sources[i]
      ? []
      : [
          {
            id: p.id,
            caption: typeof p.caption === "string" ? p.caption : "",
            status: typeof p.status === "string" ? p.status : "Unknown",
            when: reportDay(p.when) ? p.when : "",
            historicalChannels: c.calendarCheck.channels[i],
            calendarSource: sources[i],
            agencyOnly: true,
            media: [],
          },
        ],
  );
}

// Old saved previews may contain only a total. Never guess why a file
// was withheld or treat attachment counts as successful image loads.
export function hiddenMedia(total, links) {
  if (!total) return "";
  if (!Number.isInteger(links) || links < 0 || links > total)
    return total + (total === 1 ? " attachment hidden" : " attachments hidden");
  const other = total - links;
  return (
    "Hidden: " +
    [
      links &&
        links +
          (links === 1
            ? " unverified library link"
            : " unverified library links"),
      other &&
        other +
          (other === 1
            ? " external or unsupported attachment"
            : " external or unsupported attachments"),
    ]
      .filter(Boolean)
      .join(" · ")
  );
}

// Compare saved local months without converting through the browser's zone.
// Ties prefer the upcoming month.
export function nearestPostMonth(posts, current) {
  const ordinal = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7));
  const origin = ordinal(current);
  let nearest = "",
    distance = Infinity;
  for (const { when } of posts) {
    if (!reportDay(when)) continue;
    const key = when.slice(0, 7);
    const diff = Math.abs(ordinal(key) - origin);
    if (diff < distance || (diff === distance && key > nearest)) {
      nearest = key;
      distance = diff;
      if (!diff) break;
    }
  }
  return nearest;
}
