import test from "node:test";
import assert from "node:assert/strict";
import { accessFor, reviewerView, reviewDecision } from "./reviewer.js";
import { clientSummary } from "./client/summary.js";
import {
  reviewAges,
  ageLabel,
  reminderText,
  shareUrl,
} from "./client/approvals.js";

const now = Date.parse("2031-03-10T12:00Z");
const submitted = (hours) => ({
  status: "In review",
  reviewRequestedAt: new Date(now - hours * 3600000).toISOString(),
});
const c = {
  name: "Test",
  id: "a",
  zone: "America/New_York",
  profiles: [],
  accounts: [],
  reviewerLink: { token: "limited", expires: now + 1 },
  link: { token: "editor", expires: now + 100 },
  posts: [submitted(48)],
};

test("review age measures elapsed hours, excluding archives and unknown dates from follow-up", () => {
  const posts = [
    submitted(48),
    submitted(47.9999),
    submitted(0),
    { ...submitted(90), status: "Approved" },
    { ...submitted(200), agencyOnly: true },
    { status: "In review", when: "2025-01-01T10:00" },
    submitted(-1),
  ];
  const threshold = [submitted(48)];
  assert.equal(reviewAges(threshold, now - 60_000).due, 0);
  assert.equal(reviewAges(threshold, now).due, 1);
  assert.equal(ageLabel(reviewAges(threshold, now)), "In review for 2d");
  const ages = reviewAges(posts, now);
  assert.deepEqual(ages, { count: 5, due: 1, unknown: 2, oldestHours: 48 });
  assert.match(ageLabel(ages), /2d.*2 undated/);
  const [row] = clientSummary(
    [{ ...c, posts: [...posts, { ...submitted(111), remote: true }] }],
    new Date(now),
  );
  assert.deepEqual(row.approvals, ages);
  assert.ok(!("reviewerLink" in row));
});

test("manual reminders require pending posts and a current reviewer link, never an editor link", () => {
  const origin = "https://example.test";
  const text = reminderText(c, origin, now);
  assert.equal(shareUrl(c.reviewerLink, origin, false, now + 1), "");
  assert.equal(shareUrl(null, origin), "");
  assert.equal(
    shareUrl(c.link, origin, true, now),
    origin + "/connect#connect=editor",
  );
  assert.match(text, /1 post is ready.*review/);
  assert.match(text, /example.test\/approvals#client=limited/);
  assert.doesNotMatch(text, /editor/);
  assert.equal(reminderText(c, origin, now + 1), "");
  assert.equal(reminderText({ ...c, reviewerLink: null }, origin, now), "");
  assert.equal(reminderText({ ...c, posts: [] }, origin, now), "");
  assert.equal(accessFor(c, "limited", now), "reviewer");
  assert.equal(accessFor(c, "limited", now + 1), undefined);
  assert.equal(
    accessFor({ ...c, agencyOnly: true }, "limited", now),
    undefined,
  );
  assert.equal(accessFor(c, "editor", now + 1), "editor");
});

test("reviewers see no archived posts or internal notes; remote decisions stay local and versioned", () => {
  const old = {
    ...submitted(10),
    remote: true,
    caption: "Sample",
    id: "p",
    version: "v1",
    accounts: ["a"],
    note: "Internal note",
  };
  const client = {
    ...c,
    accounts: [{ id: "a", platform: "facebook", status: "connected" }],
    posts: [old, { ...old, id: "archive", accounts: ["missing"] }],
  };
  const posts = reviewerView(client).posts;
  assert.equal(posts.length, 1);
  assert.ok(!("note" in posts[0]));
  const decision = { id: "p", revision: 0, version: "v1" };
  assert.throws(
    () => reviewDecision(client, "approve", { ...decision, id: "archive" }),
    /left review/,
  );
  assert.throws(
    () => reviewDecision(client, "approve", { ...decision, version: "v2" }),
    /left review/,
  );
  reviewDecision(client, "approve", decision);
  assert.equal(old.status, "Approved");
  assert.equal(old.version, "v1");
  assert.equal(old.localReview, true);
  const another = {
    ...old,
    status: "In review",
    revision: 0,
    localReview: false,
  };
  reviewDecision({ ...client, posts: [another] }, "revise", {
    ...decision,
    note: "Recheck",
  });
  assert.equal(another.localReview, true);
  assert.equal(another.status, "Changes requested");
  assert.equal(old.revision, 1);
  assert.equal(reviewerView(client).posts.length, 0);
});

test("portable single and batch reviews use actual submission times, not dates copied from input", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => delete globalThis.document,
  );
  const data = {
    clients: [
      {
        id: "a",
        posts: [],
        demo: true,
        accounts: [{ id: "a", platform: "facebook", status: "connected" }],
      },
    ],
  };
  const change = (action, input) =>
    portableRequest("/api/change/a", { action, input }, data);
  const start = Date.now();
  const row = {
    caption: "Sample",
    accounts: ["a"],
    reviewRequestedAt: "2000-01-01",
  };
  const imported = await change("import", { review: true, rows: [row] });
  assert.ok(Date.parse(imported.posts[0].reviewRequestedAt) >= start);
  const revised = await change("revise", {
    ...imported.posts[0],
    note: "More detail",
  });
  assert.ok(!revised.posts[0].reviewRequestedAt);
  const sent = await change("review", revised.posts[0]);
  assert.ok(Date.parse(sent.posts[0].reviewRequestedAt) >= start);
  assert.ok(
    !(await change("approve", sent.posts[0])).posts[0].reviewRequestedAt,
  );
});
