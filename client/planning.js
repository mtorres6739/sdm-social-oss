import { DateTime } from "luxon";
import { mentions, normalized as normalize } from "./brand.js";

export function forAgencyOnly(c, p) {
  return !!(
    c.agencyOnly ||
    p.agencyOnly ||
    (p.remote &&
      ((c.matchState && c.matchState !== "confirmed") ||
        !Array.isArray(p.accounts) ||
        !p.accounts.length ||
        p.accounts.some((id) => !c.accounts.some((a) => a.id === id))))
  );
}
export const calendarPosts = (c) => c.posts.filter((p) => !forAgencyOnly(c, p));

// Persisted times are wall times in the client's zone, never the operator's.
export const localNow = (c, now = new Date()) =>
  DateTime.fromJSDate(now, { zone: c.zone || "invalid" });

export function localSlot(when, zone) {
  if (
    !zone ||
    typeof when !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when)
  )
    return null;
  const slot = DateTime.fromISO(when, { zone });
  if (
    !slot.isValid ||
    slot.toFormat("yyyy-MM-dd'T'HH:mm") !== when ||
    slot.getPossibleOffsets().length !== 1
  )
    return null;
  return slot;
}

export function readiness(c, post, now = Date.now()) {
  const slot = localSlot(post.when, c.zone);
  return {
    needsTime: !slot || slot.toMillis() <= now + 60000,
    needsChannel:
      !Array.isArray(post.accounts) ||
      !post.accounts.length ||
      post.accounts.some(
        (id) =>
          !c.accounts.some((a) => a.id === id && a.status === "connected"),
      ),
  };
}

export const hasPlaceholder = (caption) => /\[[^\]]+\]/.test(caption);
export function reviewIssue(c, post) {
  if (hasPlaceholder(post.caption))
    return "Replace bracketed text before review or save a draft.";
  if (readiness(c, post).needsChannel)
    return "Choose connected accounts for review or save drafts without accounts.";
  return "";
}

// Don't count withdrawn or failed attempts toward the editorial target.
const active = new Set([
  "Scheduled",
  "Published",
  "Publishing",
  "Partial",
  "Draft",
  "In review",
  "Approved",
  "Changes requested",
]);
export const editorialPost = (post) => active.has(post.status);
export function activeCaptionKeys(posts) {
  return new Set(posts.filter(editorialPost).map((p) => normalize(p.caption)));
}
export function duplicateIndexes(posts, rows) {
  const seen = activeCaptionKeys(posts);
  const duplicates = new Set();
  rows.forEach(({ caption }, i) => {
    const key = normalize(caption);
    if (key && seen.has(key)) duplicates.add(i);
    seen.add(key);
  });
  return duplicates;
}

export function monthPlan(
  c,
  { month, weekdays, hour, target },
  now = new Date(),
) {
  const clock = localNow(c, now);
  const start =
    typeof month === "string" &&
    /^\d{4}-\d\d$/.test(month) &&
    DateTime.fromISO(month + "-01", { zone: clock.zoneName });
  if (
    !clock.isValid ||
    !start?.isValid ||
    start < clock.startOf("month") ||
    !Number.isInteger(target) ||
    target < 1 ||
    target > 31 ||
    !Array.isArray(weekdays) ||
    !weekdays.length ||
    weekdays.length > 7 ||
    !weekdays.every((day) => Number.isInteger(day) && day >= 1 && day <= 7) ||
    typeof hour !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(hour)
  )
    return null;
  const booked = calendarPosts(c).filter(
    (p) =>
      editorialPost(p) &&
      p.when?.startsWith(month + "-") &&
      DateTime.fromISO(p.when, { zone: clock.zoneName }).isValid,
  );
  const occupied = new Set(booked.map((p) => p.when.slice(0, 10)));
  const available = [];
  for (let i = 0; i < start.daysInMonth; i++) {
    const date = start.plus({ days: i });
    if (!weekdays.includes(date.weekday) || occupied.has(date.toISODate()))
      continue;
    const when = date.toISODate() + "T" + hour;
    const slot = localSlot(when, clock.zoneName);
    if (slot && slot.toMillis() > clock.toMillis() + 60000)
      available.push(when);
  }
  const remaining = Math.max(0, target - booked.length);
  const count = Math.min(remaining, available.length);
  // Spread a short plan across the available dates rather than front-loading it.
  const dates = Array.from(
    { length: count },
    (_, i) =>
      available[
        count === 1 ? 0 : Math.round((i * (available.length - 1)) / (count - 1))
      ],
  );
  return {
    existing: booked.length,
    dates,
    shortfall: remaining - count,
    available,
  };
}

export function monthlyConflict(c, settings, rows, review, now) {
  const plan = monthPlan(c, settings, now);
  if (
    !plan ||
    !Array.isArray(rows) ||
    !rows.length ||
    rows.some(
      (r) =>
        !r ||
        typeof r.caption !== "string" ||
        !r.caption.trim() ||
        r.caption.length > 15000 ||
        !Array.isArray(r.accounts),
    ) ||
    rows.length > plan.dates.length ||
    new Set(rows.map((r) => r.when)).size !== rows.length ||
    rows.some((r) => !plan.available.includes(r.when))
  )
    return "The calendar or available dates changed. Refresh the calendar and recheck this month.";
  if (duplicateIndexes(calendarPosts(c), rows).size)
    return "A caption repeats another post. Edit it before saving.";
  for (const row of rows) {
    if (review) {
      const issue = reviewIssue(c, row);
      if (issue) return issue;
    } else if (row.accounts.length && readiness(c, row).needsChannel) {
      return "Reconnect selected accounts or save drafts without accounts.";
    }
  }
  return "";
}

export const themes = [
  "Practical tip",
  "Common question",
  "Service spotlight",
  "Behind the scenes",
  "Local community",
  "Planning ahead",
];
const campaignPrompts = {
  "Build awareness": "add a practical tip",
  "Encourage inquiries": "answer a common concern and invite a question",
  "Explain a service": "explain the first step in plain language",
  "Start conversations": "share a tip and ask readers what works for them",
};
export const campaignGoals = Object.keys(campaignPrompts);
// The lookback is anchored to the planned month, not the operator's timezone.
// Include already booked dates in that month. Only topic labels leave the browser.
export function rotateTopics(c, dates, topic = "") {
  if (!dates.length) return [];
  if (topic.trim()) return dates.map(() => topic.trim());
  const services = new Map();
  for (const item of (c.services || "").split(/[,\n]/)) {
    const key = normalize(item);
    if (key && !services.has(key))
      services.set(key, { label: item.trim(), count: 0, last: "" });
  }
  if (!services.size) return [];
  const start = DateTime.fromISO(dates[0].slice(0, 7) + "-01", { zone: "utc" });
  const cutoff = start.minus({ days: 90 }).toISODate();
  const end = start.plus({ months: 1 }).toISODate();
  for (const post of calendarPosts(c)) {
    if (
      !editorialPost(post) ||
      !post.when ||
      post.when < cutoff ||
      post.when >= end
    )
      continue;
    const text = normalize(post.caption);
    for (const [key, stat] of services) {
      if (!mentions(text, key)) continue;
      stat.count++;
      if (post.when > stat.last) stat.last = post.when;
    }
  }
  // Use each distinct service once per cycle, starting with the least covered.
  const ranked = [...services.values()].sort(
    (a, b) => a.count - b.count || a.last.localeCompare(b.last),
  );
  return dates.map((_, i) => ranked[i % ranked.length].label);
}

export function monthlyFocus({ goal, topic, channels, topics }, part, offset) {
  const custom = topic.trim();
  return [
    goal,
    custom
      ? custom.slice(0, 240)
      : topics.length
        ? "Use the service assigned to each date."
        : "Rotate through available core services. If none are provided, vary the angle without inventing services.",
    channels.length
      ? "For: " + [...new Set(channels)].join(", ").slice(0, 80)
      : "",
    "Write distinct captions in this order. Do not include dates, headings, or placeholders. Use only verified facts.",
    ...part.map((d, i) => {
      const index = offset + i;
      const label = !custom && topics[index]?.replace(/\s+/g, " ");
      // Keep distinguishing qualifiers at the end of long names inside the batch budget.
      const subject = !label
        ? ""
        : " · " +
          (label.length > 76
            ? label.slice(0, 39) + "…" + label.slice(-36)
            : label);
      return d.slice(0, 10) + ": " + themes[index % themes.length] + subject;
    }),
  ]
    .filter(Boolean)
    .join("\n");
}

export function sampleCaptions(
  c,
  topic,
  dates,
  goal = campaignGoals[0],
  topics = rotateTopics(c, dates, topic),
) {
  return dates.map((when, i) => {
    const subject = topics[i] || c.industry || c.name;
    const day = DateTime.fromISO(when, { zone: "utc" }).toFormat("MMMM d");
    const caption = [
      `Thinking about ${subject}? Here’s one useful tip for ${day}: [${campaignPrompts[goal]}].`,
      `A question for ${day}: What do you want to know about ${subject}? Ask us below.`,
      `Our ${day} spotlight: ${subject}. [Describe one verified benefit, then ${campaignPrompts[goal]}.]`,
      `Behind the scenes at ${c.name} on ${day}: [show a real detail about ${subject}].`,
      `A question for our community on ${day}: What matters most to you about ${subject}?`,
      `Planning ahead for ${subject}? Our ${day} checklist: [add two verified steps].`,
    ][i % themes.length];
    return c.preferredCta && i % 3 === 0
      ? caption + " " + c.preferredCta
      : caption;
  });
}

export async function generateMonth(dates, requestBatch, progress) {
  const captions = [];
  for (let i = 0; i < dates.length; i += 7) {
    const part = dates.slice(i, i + 7);
    progress(i);
    try {
      const result = await requestBatch(part, i);
      if (!Array.isArray(result)) throw Error("No captions returned.");
      const received = result
        .slice(0, part.length)
        .map((s) => (typeof s === "string" ? s.trim() : ""));
      captions.push(...received);
      if (received.length !== part.length || received.some((s) => !s))
        throw Error("Incomplete response.");
    } catch {
      return {
        captions: dates.map((_, j) => captions[j] || ""),
        incomplete: true,
      };
    }
  }
  return { captions, incomplete: false };
}
