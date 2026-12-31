import { captionIssue, mentions, normalized } from "./brand.js";
import { hasPlaceholder } from "./planning.js";

// Bounded for 120 captions in one check/confirmation, including JSON escaping.
// This is an editorial limit, not a promise about network publishing limits.
export const prepLimit = 2200;
export const purposes = ["Guide", "Service", "Community", "Conversation"];

export function copyRows(plans) {
  return plans.map(({ ref, drafts }) => ({
    ref,
    rows: drafts.map(({ when, caption }) => ({ when, caption })),
  }));
}

export function writingGuide(c) {
  const guide = {};
  for (const key of [
    "voice",
    "audience",
    "serviceArea",
    "preferredCta",
    "avoidPhrases",
    "guidelines",
  ]) {
    if (typeof c[key] === "string" && normalized(c[key]))
      guide[key] = c[key].trim();
  }
  return guide;
}

const opening = (text) =>
  text
    .match(/[\p{L}\p{N}]+/gu)
    ?.slice(0, 5)
    .join(" ") || "";
const claims =
  /(?:\b(?:guarantee(?:d|s)?|best[- ](?:rated|selling|in|on|price|service)|(?:we|you) (?:always|never) (?:deliver|provide|pay|save|receive|get|achieve|charge|win|lose)|proven|certified|testimonial|results? in|number one|limited time|free (?:service|sample|trial|quote|consultation|delivery|shipping)|discount)\b|\p{Sc}\s*\d|\d\s*%|#1\b)/u;
const invitation =
  /[?？]|\b(?:ask|book|call|comment|contact|dm|email|join|learn|message|reach out|reply|reserve|save|send|share|sign up|tell us|visit)\b/;

// Live checks use only this client's in-memory proposal. The server repeats
// them with the attributable active history before it signs a save.
export function copyChecks(plan, rows, prior = null, catalog = []) {
  const guide = plan.guide || {};
  const cta = normalized(guide.preferredCta);
  const strip = (text) =>
    cta && text.endsWith(" " + cta)
      ? text.slice(0, -cta.length).trimEnd()
      : text;
  const bodies = [
    ...plan.drafts.map((d) => strip(normalized(d.caption))),
    ...catalog,
  ];
  const past = prior ? [...prior] : [];
  const seen = new Set();
  const starts = new Set();
  let previousCta = false;
  return rows.map(({ when, caption }, i) => {
    const text = normalized(caption),
      main = strip(text);
    const { topic } = plan.drafts[i];
    const blockers = [],
      advice = [];
    if (!text || !/[\p{L}\p{N}]/u.test(text))
      blockers.push("Write a caption with words or numbers.");
    if (caption.length > prepLimit)
      blockers.push("Shorten the caption to " + prepLimit + " characters.");
    if (hasPlaceholder(caption) || hasPlaceholder(text))
      blockers.push("Replace bracketed text.");
    const issue = captionIssue(guide, caption);
    if (issue) blockers.push(issue);
    const template = bodies.find(
      (body) => text === body || text.startsWith(body + " "),
    );
    const key = template || main;
    if (
      text &&
      (seen.has(key) ||
        prior?.has(text) ||
        prior?.has(key) ||
        (template && past.some((s) => s.startsWith(template + " "))) ||
        (cta && prior?.has(key + " " + cta)))
    )
      blockers.push(
        "This copy repeats a draft or active post. Rewrite the body.",
      );
    seen.add(key);
    if (text) {
      const start = opening(main);
      if (start.split(" ").length === 5 && starts.has(start))
        advice.push("Vary the repeated opening.");
      starts.add(start);
      if (claims.test(text)) advice.push("Verify the claim, price or offer.");
      if (!mentions(text, normalized(topic)))
        advice.push("Check the link to the planned topic.");
      const hasCta = !!cta && text.includes(cta);
      if (!hasCta && !invitation.test(text))
        advice.push("Consider a question or next step.");
      if (hasCta && previousCta)
        advice.push("Vary the repeated call to action.");
      previousCta = hasCta;
    }
    return { when, blockers, advice };
  });
}
export function checkTotals(checks) {
  return checks.reduce(
    (result, row) => {
      if (row.blockers.length) result.blocked++;
      else if (row.advice.length) result.flagged++;
      else result.clear++;
      return result;
    },
    { clear: 0, flagged: 0, blocked: 0 },
  );
}
