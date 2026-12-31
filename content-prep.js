import { createHmac, randomUUID } from "node:crypto";
import { accountHealth, healthRef } from "./account-health.js";
import { normalized, captionIssue } from "./client/brand.js";
import {
  writingGuide,
  copyChecks,
  prepLimit,
  purposes,
} from "./client/editorial.js";
import {
  calendarPosts,
  hasPlaceholder,
  localNow,
  localSlot,
  monthPlan,
  monthlyConflict,
  rotateTopics,
  activeCaptionKeys,
  editorialPost,
} from "./client/planning.js";

const lifetime = 10 * 60 * 1000;
const changed =
  "The batch changed or expired. Check the clients and preview again.";
function requirePrep(ok, message = changed, status = 409) {
  if (!ok) throw Object.assign(Error(message), { status });
}
function settings(month, target) {
  return { month, target, weekdays: [1, 3, 5], hour: "09:00" };
}
const text = (value) => typeof value === "string" && !!normalized(value);
const useful = (value) =>
  text(value) &&
  /[\p{L}\p{N}]/u.test(normalized(value)) &&
  !hasPlaceholder(value);
const operationID = (id) =>
  typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
function checkTarget(n) {
  requirePrep(
    [4, 8, 12].includes(n),
    "Choose 4, 8 or 12 posts per client.",
    400,
  );
}
function checkRefs(refs) {
  requirePrep(
    Array.isArray(refs) &&
      refs.length > 0 &&
      refs.length <= 10 &&
      new Set(refs).size === refs.length &&
      refs.every(
        (ref) => typeof ref === "string" && /^[a-f0-9]{64}$/.test(ref),
      ),
    "Select 1–10 different clients.",
    400,
  );
}

// Date-free openings make previous uses detectable. Don't turn internal brand
// guidelines, unverified claims or appointment times into customer-facing copy.
// Four options per editorial intent. Labels describe the planned angle;
// a human editor can change the wording and should check the fit.
const intent = [3, 1, 0, 2, 0, 2, 3, 0, 2, 1, 2, 0, 3, 1, 3, 1];
const angles = [
  (s) =>
    `What would you like to know about ${s}? Leave a question for our next Q&A.`,
  (s) =>
    `Comparing options for ${s}? Ask what’s included, what’s optional and what might change the final cost.`,
  (s) =>
    `Before you get started with ${s}, write down the one outcome that matters most to you. It’s a useful place to start the conversation.`,
  (s) =>
    `What made you look into ${s} for the first time? We’d love to hear your story.`,
  (s) =>
    `Planning ahead for ${s}? Note your ideal timeline and any dates you need to work around before you reach out.`,
  (s) =>
    `If you could change one thing about your last experience with ${s}, what would you do differently?`,
  (s) =>
    `When you’re reading about ${s}, which terms could use a plain-language explanation?`,
  (s) =>
    `A useful question to ask about ${s}: “What happens next, and what do I need to have ready?”`,
  (s) => `What’s the best advice someone has given you about ${s}?`,
  (s) =>
    `Making a shortlist for ${s}? Try asking each provider the same three questions so you can compare the answers side by side.`,
  (s) =>
    `Think back to the first time you considered ${s}. What do you wish someone had explained sooner?`,
  (s) =>
    `Is ${s} on your to-do list? Start by separating your must-haves from the things that would simply be nice to have.`,
  (s) =>
    `Have a question about ${s} that a quick search hasn’t answered? Tell us what’s missing.`,
  (s) =>
    `Want to know how ${s} could fit your plans? Tell us what you have in mind and what you’re still deciding.`,
  (s) => `What’s one misconception about ${s} you’d like to see cleared up?`,
  (s) =>
    `Let’s talk about ${s}. What would help you decide whether it’s the right fit for you?`,
];
const detectionAngles = [
  ...angles,
  (s) =>
    `Looking at reviews for ${s}? Seek out examples that describe a situation like yours, not just the star rating.`,
  (s) =>
    `Not sure where to begin with ${s}? Bring a short list of questions and ask for the steps in writing.`,
];
function compose(c, plan, month) {
  const prior = activeCaptionKeys(calendarPosts(c));
  const topics = rotateTopics(c, plan.dates);
  if (!topics.length || topics.some((s) => !useful(s) || s.length > 100))
    return null;
  const drafts = [],
    previous = [...prior];
  const cta = text(c.preferredCta) ? c.preferredCta.trim() : "";
  if (cta && (!useful(cta) || cta.length > 200)) return null;
  // Rotate the starting angle per workspace without comparing clients’ copy.
  const start =
    (parseInt(healthRef(c.id).slice(0, 4), 16) + Number(month.slice(-2)) * 3) %
    angles.length;
  const choices = plan.dates.map((when, i) => {
    const possible = [];
    const topic = topics[i];
    for (let n = 0; n < angles.length; n++) {
      const index = (start + i + n) % angles.length;
      const body = angles[index](topic);
      const key = normalized(body);
      const caption = cta && i % 3 === 0 ? body + " " + cta : body;
      if (
        captionIssue(c, caption) ||
        hasPlaceholder(caption) ||
        hasPlaceholder(normalized(caption)) ||
        prior.has(key) ||
        previous.some((s) => s.startsWith(key + " "))
      )
        continue;
      possible.push({
        index,
        draft: { topic, when, caption, purpose: purposes[intent[index]] },
      });
    }
    const desired = purposes[(start + i) % purposes.length];
    return possible.sort(
      (a, b) =>
        Number(b.draft.purpose === desired) -
        Number(a.draft.purpose === desired),
    );
  });
  // A topic with only one usable angle may need an earlier draft to move.
  const taken = new Map();
  function assign(i, visited) {
    for (const { index, draft } of choices[i]) {
      if (visited.has(index)) continue;
      visited.add(index);
      if (!taken.has(index) || assign(taken.get(index), visited)) {
        taken.set(index, i);
        drafts[i] = draft;
        return true;
      }
    }
    return false;
  }
  for (let i = 0; i < choices.length; i++)
    if (!assign(i, new Set())) return null;
  return drafts;
}

function inspect(c, h, target, now) {
  const base = { ref: h.id, name: h.name };
  const stop = (reason) => ({ ...base, state: "paused", reason });
  if (h.category === "matches") return stop("Check profile ownership");
  if (
    h.issues.some((k) => ["ownership", "directory"].includes(k)) ||
    /^Unnamed workspace(?: ·|$)/.test(h.name)
  )
    return stop("Check client identity");
  const clock = localNow(c, now);
  if (!clock.isValid) return stop("Check time zone");
  if (h.upcoming === null) return stop("Check scheduled dates");
  const month = clock.plus({ months: 1 }).toFormat("yyyy-MM");
  if (
    calendarPosts(c).some(
      (p) =>
        editorialPost(p) &&
        p.when != null &&
        (typeof p.when !== "string" ||
          (p.when.startsWith(month + "-") && !localSlot(p.when, c.zone))),
    )
  )
    return stop("Check next month’s dates");
  const plan = monthPlan(c, settings(month, target), now);
  if (!plan || plan.shortfall) return stop("Check available dates");
  const missing = [];
  if (!useful(c.services)) missing.push("core services");
  if (!useful(c.voice)) missing.push("writing style");
  if (!useful(c.audience)) missing.push("audience");
  if (!useful(c.preferredCta)) missing.push("call to action");
  const info = {
    ...base,
    missing,
    emptyLibrary: !c.library?.length,
    month,
    zone: c.zone,
    existing: plan.existing,
    count: plan.dates.length,
  };
  if (!plan.dates.length)
    return { ...info, state: "covered", reason: "Target met" };
  if (!useful(c.services) || c.services.length > 10000)
    return { ...info, state: "setup", reason: "Check core services" };
  const drafts = compose(c, plan, month);
  if (!drafts)
    return {
      ...info,
      state: "setup",
      reason: "Check services, wording or repeats",
    };
  const notes = missing.map((item) => "No " + item);
  if (info.emptyLibrary) notes.push("No saved library uploads");
  if (!h.connected) notes.push("No connected account");
  if (new Set(drafts.map((d) => normalized(d.topic))).size < drafts.length)
    notes.push("Repeated service topics");
  if (text(c.guidelines)) notes.push("Check editorial notes");
  return { ...info, state: "ready", notes, drafts };
}
function inspectPortfolio(db, target, now, refs) {
  checkTarget(target);
  const clients = new Map(
    db.clients
      .filter((c) => !c.demo && !c.agencyOnly)
      .map((c) => [healthRef(c.id), c]),
  );
  const health = new Map(accountHealth(db, now).rows.map((h) => [h.id, h]));
  return (refs || [...clients.keys()]).map((ref) => {
    const c = clients.get(ref),
      h = health.get(ref);
    requirePrep(c && h);
    return { c, h, plan: inspect(c, h, target, now) };
  });
}
export function prepReadiness(db, target, now = new Date()) {
  const rows = inspectPortfolio(db, target, now).map(
    ({ plan: { drafts, ...row } }) => row,
  );
  return { rows, target, checkedAt: now.toISOString() };
}

// Private evidence is sealed but never sent to the browser. In particular
// equal totals, dates and names are not proof that the same records survived.
function seal(auth, kind, value) {
  return createHmac("sha256", auth.key)
    .update("SDM content prep v1:" + kind)
    .update(JSON.stringify([auth.session, value]))
    .digest("hex");
}
function project(
  db,
  { target, refs, operation, expires },
  auth,
  now,
  editing = false,
) {
  checkRefs(refs);
  const selection = inspectPortfolio(db, target, now, refs);
  requirePrep(selection.every((x) => x.plan.state === "ready"));
  const plans = selection.map(({ c, plan }) =>
    editing ? { ...plan, guide: writingGuide(c) } : plan,
  );
  const proof = selection.map(({ c, h }) => [
    h.assignment,
    h.match,
    c.workspace,
    c.name,
    c.profiles,
    c.accounts.map((a) => [a.id, a.profileId, a.status]),
    c.industry,
    c.services,
    c.about,
    c.voice,
    c.audience,
    c.serviceArea,
    c.preferredCta,
    c.avoidPhrases,
    c.guidelines,
    c.library,
    c.link,
    c.reviewerLink,
    c.connectLink,
    c.posts.map((p) => [
      p.id,
      p.revision,
      p.when,
      p.status,
      p.caption,
      p.accounts,
      p.agencyOnly,
      p.remote,
    ]),
  ]);
  // A new preview may resume in-memory edits only for unchanged evidence
  // and the same authority. Confirmation always binds a fresh operation.
  const context = seal(auth, "saved context", [target, plans, proof]);
  const revision = seal(auth, editing ? "editable" : "preview", [
    operation,
    expires,
    context,
  ]);
  return {
    selection,
    preview: {
      operation,
      expires,
      target,
      refs,
      plans,
      revision,
      ...(editing ? { context } : {}),
    },
  };
}
export function previewDrafts(
  db,
  target,
  refs,
  auth,
  now = new Date(),
  editing = false,
) {
  return project(
    db,
    { target, refs, operation: randomUUID(), expires: +now + lifetime },
    auth,
    now,
    editing,
  ).preview;
}
export function prepReceipt(db, operation, auth) {
  requirePrep(operationID(operation), "Invalid batch reference.", 400);
  const key = seal(auth, "receipt", operation);
  const result = db.prepReceipts?.find((r) => r.key === key);
  return result
    ? {
        operation,
        saved: true,
        total: result.total,
        clients: result.clients,
        savedAt: result.savedAt,
        ...(result.edition ? { edition: result.edition } : {}),
      }
    : { operation, saved: false };
}
function exact(value, fields) {
  return (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((k) => Object.hasOwn(value, k))
  );
}
const basics = ["operation", "target", "refs", "expires", "revision"];
function verified(db, input, auth, now, editing) {
  const { operation, expires, revision } = input;
  requirePrep(
    operationID(operation) && typeof revision === "string",
    "Check the batch reference.",
    400,
  );
  requirePrep(
    Number.isSafeInteger(expires) &&
      expires > +now &&
      expires <= +now + lifetime &&
      !prepReceipt(db, operation, auth).saved,
  );
  const result = project(db, input, auth, now, editing);
  requirePrep(result.preview.revision === revision);
  return result;
}

// Only captions may change. Identity and dates come from the original
// projection; require complete, ordered references even for unchanged rows.
function assess(db, input, auth, now) {
  const { selection, preview } = verified(db, input, auth, now, true);
  const { copy } = input;
  const requireCopy = (ok) =>
    requirePrep(ok, "Check the clients and caption slots in this batch.", 400);
  requireCopy(Array.isArray(copy) && copy.length === selection.length);
  const checks = selection.map(({ c, plan }, i) => {
    const group = copy[i];
    requireCopy(
      exact(group, ["ref", "rows"]) &&
        group.ref === plan.ref &&
        Array.isArray(group.rows) &&
        group.rows.length === plan.drafts.length,
    );
    const rows = group.rows.map((r, j) => {
      requireCopy(
        exact(r, ["when", "caption"]) &&
          r.when === plan.drafts[j].when &&
          typeof r.caption === "string" &&
          r.caption.length <= prepLimit,
      );
      return { when: r.when, caption: r.caption };
    });
    // The current proposal intentionally omits old templates. Include
    // alternatives so editing an old body back in cannot bypass history
    // checks just by replacing the original call to action.
    const topics = new Set(
      c.services
        .split(/[,\n]/)
        .map((s) => normalized(s))
        .filter((s) => s && s.length <= 100),
    );
    const catalog = [];
    const captions = rows.map((row) => normalized(row.caption));
    for (const topic of topics) {
      // Only candidate texts mentioned by an edited draft can match.
      if (captions.some((text) => text.includes(topic)))
        for (const angle of detectionAngles)
          catalog.push(normalized(angle(topic)));
    }
    const items = copyChecks(
      preview.plans[i],
      rows,
      activeCaptionKeys(calendarPosts(c)),
      catalog,
    );
    plan.drafts = rows;
    return { ref: plan.ref, items };
  });
  const review = checks.some((g) => g.items.some((d) => d.blockers.length))
    ? null
    : seal(auth, "checked copy", [
        preview.revision,
        selection.map(({ plan }) => [plan.ref, plan.drafts]),
        checks,
      ]);
  // Keep operation-level deduplication, but never credit one revision for
  // another revision's receipt, even if every count is identical.
  const edition = review ? seal(auth, "edition", review) : null;
  return {
    selection,
    result: { operation: preview.operation, checks, review, edition },
  };
}
export function recheckDrafts(db, input, auth, now = new Date()) {
  requirePrep(
    exact(input, [...basics, "copy"]),
    "Check the draft preview.",
    400,
  );
  return assess(db, input, auth, now).result;
}
export function savePrepared(db, input, auth, validatePost, now = new Date()) {
  const { operation, confirm } = input || {};
  const editing = !!input && Object.hasOwn(input, "copy");
  requirePrep(
    confirm === true &&
      exact(input, [
        ...basics,
        "confirm",
        ...(editing ? ["copy", "review"] : []),
      ]),
    "Confirm the exact draft preview.",
    400,
  );
  let selection, edition;
  if (editing) {
    const checked = assess(db, input, auth, now);
    requirePrep(
      checked.result.review && checked.result.review === input.review,
    );
    selection = checked.selection;
    edition = checked.result.edition;
  } else {
    selection = verified(db, input, auth, now, false).selection;
  }
  const changes = new Map();
  let total = 0;
  for (const { c, plan } of selection) {
    const drafts = plan.drafts.map(({ caption, when }) => ({
      ...validatePost(c, { caption, when, accounts: [], media: [] }),
      monthlyPlan: true,
      status: "Draft",
    }));
    requirePrep(
      !monthlyConflict(
        c,
        settings(plan.month, input.target),
        drafts,
        false,
        now,
      ),
    );
    total += drafts.length;
    changes.set(c, { ...c, posts: [...drafts, ...c.posts] });
  }
  const receipt = {
    key: seal(auth, "receipt", operation),
    ...(edition ? { edition } : {}),
    total,
    clients: changes.size,
    savedAt: now.toISOString(),
  };
  const next = {
    ...db,
    clients: db.clients.map((c) => changes.get(c) || c),
    prepReceipts: [
      receipt,
      ...(db.prepReceipts || []).filter(
        (r) => Date.parse(r.savedAt) > +now - 86400000,
      ),
    ],
  };
  return { next, result: prepReceipt(next, operation, auth) };
}
