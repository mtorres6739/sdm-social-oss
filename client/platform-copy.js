import { captionSize, contentParts, ruleFor } from "./network-rules.js";
import { captionIssue } from "./brand.js";

// Editorial budgets are intentionally softer and shorter than the transport
// limits. Never use the budget to reject a user's valid longer caption.
export const formats = {
  instagram: {
    target: 180,
    size: [1080, 1350],
    style: "Visual lead, then a short invitation",
  },
  facebook: {
    target: 220,
    size: [1200, 630],
    style: "Community news and a question",
  },
  linkedin: {
    target: 550,
    size: [1200, 627],
    style: "Key takeaway, then context for colleagues",
  },
  twitter: {
    target: 140,
    size: [1600, 900],
    style: "One concise update, link last",
  },
  threads: {
    target: 200,
    size: [1080, 1080],
    style: "A conversational question and one thought",
  },
  googlebusiness: {
    target: 300,
    size: [1200, 900],
    style: "Business, service and a direct next step",
  },
  tiktok: {
    target: 90,
    size: [1080, 1920],
    style: "A short hook for a vertical post",
  },
  pinterest: {
    target: 240,
    size: [1000, 1500],
    style: "Searchable subject and save intent",
  },
  youtube: { target: 500, style: "Descriptive opening and video context" },
  bluesky: {
    target: 200,
    size: [1200, 675],
    style: "A self-contained observation with context",
  },
  snapchat: {
    target: 45,
    size: [1080, 1920],
    style: "Short Story title; check the final placement",
  },
};

const guarded =
  /(?:\d|https?:\/\/|www\.|@|\b(?:no|not|never|only|unless|except|excluding|until|while|before|after|through|from|applies|apply|terms|conditions|restrictions|subject to|disclaimer|disclosure|sponsored|partner|affiliate|paid|limited|minimum|maximum|required|qualify|for|members?|residents?|customers?|select|new clients?|participants?|exceptions?|eligib\w*|availability|excludes|valid|expires?|must|may|cannot|fees?|additional|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|n['’]t\b|#(?:ad|ads|spon|sponsored|partner|affiliate|gifted|paidpartnership)\b)/iu;
const disclosure =
  /^(?:ad|ads|spon|sponsored|partner|affiliate|gifted|paidpartnership)$/i;
const action =
  /^(?:call|visit|book|join|shop|reserve|register|see|try|order|learn|find|read|watch|ask|sign up|stop by|send|save|share|contact|come|meet|check|tap|follow|bring|tell|discover|explore|pick|take)\b/i;
const english =
  /\b(?:we|our|you|your|the|and|with|this|for|an|new|free|open|opens|today|tomorrow|now|available|before|from|on|more|at|join|visit|behind|saturday|sunday|friday|day|morning|coffee|market|team|announcement|update|is|are|it|here|ready|it’s|enjoy|business|sale|local|celebrate|happy|welcome|thank|learn|discover|tomorrow|coming|soon|special|save|limited|summer|winter|spring|fall)\b/i;
const sensitive =
  /\b(?:memorial|mourning|funeral|condolences|died|death|loss|emergency|warning|recall|private|guests|closure|safety|cancelled|canceled|accident|disaster|illness|medical|tragic|evacuation)\b/i;
const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "sentence" })
    : null;

function lines(text) {
  return text
    .split(/\r?\n/)
    .flatMap((line) =>
      segmenter
        ? Array.from(segmenter.segment(line), (s) => s.segment.trim())
        : [line.trim()],
    )
    .filter(Boolean);
}
function fits(s, k, limit) {
  return (
    s.length <= 15000 &&
    captionSize(s, k) <= limit &&
    (k !== "bluesky" || new TextEncoder().encode(s).length <= 3000)
  );
}
const join = (a, b, separator = "\n\n") =>
  [a, b].filter(Boolean).join(separator);
function withPoint(text) {
  return /[.!?…:]["’”]?$|https?:\/\/\S+$/iu.test(text) ? text : text + ".";
}

// Keep source facts intact. Prefer changing the lead and sentence selection
// over generating unsupported promises or cutting a price/link in half.
function angle(c, k, parts, alternate) {
  const [first, ...rest] = parts;
  const question = parts.find((s) => s.endsWith("?"));
  const cta = rest.find((s) => action.test(s) && !s.startsWith("Bring "));
  const name = (c.name || "").trim();
  const plain = parts.join(" ");
  const local = name && !plain.toLowerCase().includes(name.toLowerCase());
  const headline =
    first
      .replace(
        /^(?:we(?:'re|’re| are) (?:excited|thrilled|pleased) to (?:announce|share)(?: that)? |just a reminder(?: that|:)? |in case you missed it[:,]?\s*)/i,
        "",
      )
      .replace(/^[a-z]/, (l) => l.toUpperCase()) || first;
  const body = join(headline, rest.join(" "));
  const lead = (s, sep = "\n\n") =>
    join(s, parts.filter((x) => x !== s).join(" "), sep);
  const event =
    /\b(?:market|weekend|meetup|event|open house|festival|workshop|class|pop.up|performance|concert|opening)\b/i.test(
      plain,
    );
  const tip =
    /\b(?:step|tips?|how to|try|guide|advice|remember|avoid|always)\b/i.test(
      plain,
    );
  const prompt = event
    ? "Who would you bring along?"
    : tip
      ? "What works for you?"
      : "What would you like to know?";
  const informative = rest.find(
    (s) => !action.test(s) && !s.endsWith("?") && !guarded.test(s),
  );
  const quick = [headline, ...rest].join(" ");
  switch (k) {
    case "instagram":
      if (!alternate && cta) return lead(cta);
      return join(
        body,
        question || alternate
          ? "Save this for later."
          : "What catches your eye first?",
      );
    case "facebook":
      return alternate
        ? join("A note from " + name + ":", plain, "\n")
        : question
          ? lead(question)
          : join(plain, prompt);
    case "linkedin":
      if (!alternate && informative) return lead(informative);
      return join(
        event
          ? "For your calendar:"
          : tip
            ? "A practical takeaway:"
            : "For your team:",
        join(headline, rest.map((s) => "• " + s).join("\n")),
        " ",
      );
    case "twitter":
      if (!alternate && parts.length > 1) return quick;
      return join(local ? name + ":" : "Update:", quick, " ");
    case "threads":
      if (question && !alternate) return lead(question);
      return join(
        alternate
          ? "What’s your take?"
          : tip
            ? "How do you approach this?"
            : event
              ? "Making plans?"
              : "What would you add?",
        plain,
      );
    case "googlebusiness":
      return join(
        local && !alternate ? name : "Business update",
        join(parts.filter((s) => s !== cta).join(" "), cta),
        "\n",
      );
    case "tiktok":
      if (cta && !alternate) return lead(cta, "\n");
      return join(tip ? "Try this:" : "Take a look:", quick, " ");
    case "pinterest":
      return alternate
        ? join("Save for later:", quick, " ")
        : join(
            withPoint(quick),
            event
              ? "Save the date."
              : tip
                ? "Save these tips for later."
                : "Save this idea for later.",
            " ",
          );
    case "youtube":
      return join(
        alternate ? "In this video" : "About this video",
        body,
        "\n\n",
      );
    case "bluesky":
      return alternate
        ? join("A note from " + name + ":", quick, " ")
        : join(
            quick,
            tip ? "What else has worked for you?" : "What stands out to you?",
            " ",
          );
    case "snapchat":
      return alternate
        ? join("Look:", quick, " ")
        : quick
            .replace(/^Our /i, "")
            .replace(/[.!]$/, "")
            .replace(/^[a-z]/, (l) => l.toUpperCase());
  }
}
export function adaptCaption(c, source, k, peers = [], alternate = false) {
  const rule = ruleFor(k);
  if (!rule || !source?.trim())
    return { caption: "", note: "Write a caption to get started." };
  const bodies = new Set(
    [source, ...peers.map((p) => p.caption)].map((s) => contentParts(s).body),
  );
  // Only strip independent tags. Never rewrite a URL fragment or a
  // disclosure. An overlapping disclosure must be resolved by the operator.
  const bare = source.trim();
  const clean = bare
    .replace(/(^|\s)#([\p{L}\p{M}\p{N}_]+)/gu, (s, space, t, offset) => {
      if (disclosure.test(t) || /\d/u.test(t)) return s;
      if (/^(?:\s*#[\p{L}\p{N}_]+)*\s*$/u.test(bare.slice(offset + s.length)))
        return "";
      return space + t.replaceAll("_", " ");
    })
    .trim();
  const all = lines(clean);
  if (!all.length || !contentParts(clean).body)
    return { caption: "", note: "Supply the main point in words." };
  const essential = all.filter((s, i) => i === 0 || guarded.test(s));
  const warnings = [];
  if (clean !== source.trim())
    warnings.push(
      "Topic tags omitted or converted to text. Check disclosures.",
    );
  const words = clean.replace(/https?:\/\/\S+/gu, "");
  if (
    sensitive.test(words) ||
    (!english.test(words) && !action.test(words)) ||
    /[\p{Script=Han}\p{Script=Arabic}\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Devanagari}]|\b(?:para|los|con|una|nuestro|nuestra|hoy|este|por|vous|nous|les|une|avec|le|la|der|die|das|wir)\b/iu.test(
      words,
    )
  )
    return {
      caption: "",
      note: "Check tone and language. Write a version in the original voice.",
    };
  for (const cap of [formats[k].target, k === "snapchat" ? 45 : rule.limit]) {
    for (const alt of [alternate, !alternate]) {
      const render = (parts) => angle(c, k, parts, alt);
      const counts = {
        twitter: 1,
        threads: 1,
        tiktok: 2,
        bluesky: 2,
        snapchat: 1,
        pinterest: 2,
      };
      const max = (counts[k] || 40) + (alt ? 1 : 0);
      let keep = new Set(essential);
      if (!fits(render(essential), k, cap)) continue;
      // Limit work on very long imports with hundreds of short sentences.
      for (const s of all.slice(1, 40)) {
        if (keep.size >= max) break;
        if (keep.has(s)) continue;
        const next = all.filter((x) => keep.has(x) || x === s);
        if (fits(render(next), k, cap)) keep.add(s);
      }
      const used = all.filter((x) => keep.has(x));
      const candidate = render(used);
      if (
        !candidate ||
        !fits(candidate, k, cap) ||
        bodies.has(contentParts(candidate).body) ||
        captionIssue(c, candidate)
      )
        continue;
      if (used.length < all.length)
        warnings.push(
          "Shortened by whole sentences. Check details against the original.",
        );
      if (captionSize(candidate, k) > formats[k].target)
        warnings.push("Kept important details beyond the usual target.");
      return { caption: candidate, note: warnings.join(" ") };
    }
  }
  return {
    caption: "",
    note: "Write a shorter, distinct version by hand. Check dates, links and disclosures against the original.",
  };
}
