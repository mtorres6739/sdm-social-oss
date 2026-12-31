import test from "node:test";
import assert from "node:assert/strict";
import { brandPatch, captionIssue, writingBrief } from "./client/brand.js";
import {
  rotateTopics,
  sampleCaptions,
  generateMonth,
  monthlyFocus,
} from "./client/planning.js";
import { clientSummary } from "./client/summary.js";

const guide = {
  audience: "First-time homeowners",
  serviceArea: "Phoenix",
  preferredCta: "Request a quote.",
  avoidPhrases: "Guaranteed results\nFree",
  guidelines: "Confirm license details before use.",
};
const c = {
  ...guide,
  id: "a",
  name: "Studio",
  zone: "America/Phoenix",
  accounts: [{ id: "a1", platform: "facebook", status: "connected" }],
  profiles: [],
  voice: "Short and clear",
  services: "Signs, Print, Events, PRINT, , ",
  posts: [],
};
const dates = Array.from({ length: 8 }, (_, i) => `2030-05-0${i + 1}T09:00`);
const post = (caption, date = "2030-04-15", status = "Published") => ({
  when: date + "T09:00",
  caption,
  status,
  accounts: ["a1"],
});

test("guide edits are bounded and agency-managed without taking away ordinary profile edits", () => {
  assert.deepEqual(
    brandPatch({ ...guide, agencyOnly: true, posts: [] }, true),
    guide,
  );
  assert.deepEqual(brandPatch({ website: "  https://example.org  " }, false), {
    website: "https://example.org",
  });
  assert.throws(() => brandPatch({ services: "x", guidelines: "" }, false), {
    status: 403,
  });
  assert.throws(() => brandPatch({ audience: "x".repeat(301) }, true), {
    status: 400,
  });
  assert.throws(() => brandPatch({ preferredCta: ["bad"] }, true), {
    status: 400,
  });
  assert.deepEqual(brandPatch({ preferredCta: "  " }, true), {
    preferredCta: "",
  });
});

test("literal phrase checks normalize case and spacing, but not substrings", () => {
  assert.match(
    captionIssue(c, "Our GUARANTEED\n results."),
    /Guaranteed results/,
  );
  assert.match(captionIssue(c, "Freezer or ＦＲＥＥ?"), /Free/);
  assert.match(captionIssue(c, "guar\u200banteed results"), /Guaranteed/);
  assert.equal(captionIssue(c, "Freedom and freezers"), "");
  assert.equal(captionIssue({ ...c, avoidPhrases: "" }, "Free"), "");
  const [summary] = clientSummary([
    { ...c, posts: [post("Free", "2099-01-01", "Approved")] },
  ]);
  assert.equal(summary.unready, 1);
  assert.doesNotMatch(JSON.stringify(summary), /Guaranteed|First-time|Free/);
});

test("rotate underused services first, using only visible, active posts from the selected window", () => {
  const client = {
    ...c,
    posts: [
      post("Signs"),
      post("SIGNS", "2030-05-12", "Draft"),
      post("Print", "2030-02-01"),
      post("Events", "2030-01-30"),
      post("Events", "2030-06-01"),
      post("Events", "2030-04-30", "Failed"),
      post("Printables"),
      { ...post("Events"), agencyOnly: true },
      { ...post("Events"), remote: true, accounts: ["archived"] },
    ],
  };
  const topics = rotateTopics(client, dates);
  assert.deepEqual(topics, [
    "Events",
    "Print",
    "Signs",
    "Events",
    "Print",
    "Signs",
    "Events",
    "Print",
  ]);
  assert.deepEqual(
    rotateTopics(client, dates, "  One topic "),
    dates.map(() => "One topic"),
  );
  const copy = sampleCaptions(client, "", dates);
  assert.match(copy[0], /Events.*Request a quote/);
  assert.match(copy[1], /Print/);
  assert.match(sampleCaptions(client, "Override", dates)[0], /Override/);
  const missing = { ...c, services: " ,\n ", industry: "Design" };
  assert.deepEqual(rotateTopics(missing, dates), []);
  assert.match(sampleCaptions(missing, "", dates)[0], /Design/);
  assert.equal(
    rotateTopics(
      {
        ...c,
        posts: [
          post("Print", "2030-03-05"),
          post("Events", "2030-02-01"),
          post("Signs", "2030-04-01"),
        ],
      },
      dates,
    )[0],
    "Events",
  );
});

test("eight-date plans carry brand instructions and matching topics into both bounded batches, never history", async () => {
  const client = {
    ...c,
    posts: [post("Do not send this historical caption: Signs")],
    about: "A".repeat(10000),
    website: "W".repeat(9000),
  };
  const topics = rotateTopics(client, dates);
  const briefs = [];
  await generateMonth(
    dates,
    async (part, offset) => {
      const focus = monthlyFocus(
        {
          goal: "Start conversations",
          topic: "",
          channels: ["facebook", "instagram"],
          topics,
        },
        part,
        offset,
      );
      assert.ok(focus.length <= 1200);
      briefs.push(writingBrief(client, focus, true));
      return part;
    },
    () => {},
  );
  assert.equal(briefs.length, 2);
  for (const brief of briefs) {
    assert.ok(brief.length <= 6000);
    for (const value of [
      ...Object.values(guide),
      client.voice,
      "Start conversations",
      "facebook, instagram",
    ])
      assert.ok(brief.includes(value));
    assert.doesNotMatch(brief, /historical caption/);
  }
  assert.match(briefs[0], /2030-05-01: Practical tip · Print/);
  assert.doesNotMatch(briefs[0], /2030-05-08/);
  assert.match(briefs[1], /2030-05-08: Common question · Events/);
  const base = { goal: "Explain a service", topic: "", channels: [] };
  const fallback = monthlyFocus({ ...base, topics: [] }, dates.slice(0, 7), 0);
  assert.match(fallback, /Rotate through available/);
  assert.doesNotMatch(fallback, /undefined|service assigned/);
  const names = ["Interior", "Exterior"].map(
    (s) => "Shared service name ".repeat(8) + s,
  );
  const assignments = monthlyFocus(
    { ...base, topics: names },
    dates.slice(0, 2),
    0,
  );
  assert.match(assignments, /Interior\n.*Exterior/);
  const maxFocus = monthlyFocus(
    {
      goal: "Encourage inquiries",
      topic: "",
      channels: ["x".repeat(200)],
      topics: dates.map(() => "x".repeat(300)),
    },
    dates.slice(0, 7),
    0,
  );
  assert.ok(maxFocus.length <= 1200);
  assert.match(writingBrief(c, maxFocus, true), /2030-05-07/);
});

test("portable guide survives a partial save, blocks unsafe review atomically and rechecks on scheduling", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => {
      delete globalThis.document;
    },
  );
  const workspace = { clients: [{ ...structuredClone(c), demo: true }] };
  const change = (action, input) =>
    portableRequest("/api/change/a", { action, input }, workspace);
  await change("brand", {
    audience: "Small businesses",
    services: "Print, Signs",
  });
  const edited = await change("brand", { voice: "Conversational" });
  assert.equal(edited.audience, "Small businesses");
  assert.equal(edited.preferredCta, guide.preferredCta);
  assert.match(sampleCaptions(edited, "", dates)[0], /Print/);
  const row = { caption: "Ask us", when: "2099-01-01T09:00", accounts: ["a1"] };
  const rows = [row, { ...row, caption: "Free today" }];
  await assert.rejects(change("import", { rows, review: true }), /Post 2/);
  assert.equal(workspace.clients[0].posts.length, 0);
  const drafts = (await change("import", { rows, review: false })).posts;
  await assert.rejects(change("approve", drafts[1]), /blocked phrases/);
  const approved = (await change("approve", drafts[0])).posts[0];
  await change("brand", { avoidPhrases: "Ask us" });
  await assert.rejects(change("schedule", approved), /blocked phrases/);
  assert.equal(workspace.clients[0].posts[0].status, "Approved");
});
