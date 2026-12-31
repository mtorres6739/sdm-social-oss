import test from "node:test";
import assert from "node:assert/strict";
import {
  canMove,
  changedMoves,
  moveDates,
  proposeMove,
  shiftDay,
} from "./client/calendar-moves.js";
import {
  copyDraft,
  photoLink,
  savedPhotoDetails,
  captionLength,
  captionMax,
  moveMedia,
} from "./client/post-tools.js";
import { startEditions } from "./client/editions.js";
import { fromRemote } from "./providers.js";
import {
  assetInfo,
  editionIssue,
  publishIssue,
} from "./client/network-rules.js";

const now = Date.parse("2028-01-01T12:00Z");
const c = {
  id: "studio",
  zone: "America/New_York",
  accounts: [
    { id: "ig", platform: "instagram", status: "connected" },
    { id: "fb", platform: "facebook", status: "connected" },
    { id: "backup", platform: "instagram", status: "connected" },
    { id: "lost", platform: "linkedin", status: "disconnected" },
  ],
  posts: [],
};
const base = {
  id: "old",
  status: "In review",
  note: "Please change",
  reviewRequestedAt: "2028-01-01",
  monthlyPlan: true,
  caption: "Hello",
  media: ["a", "b"],
  when: "2028-02-01T10:15",
  accounts: ["ig"],
  revision: 2,
};
test("duplicate keeps content without identity or schedule; the second platform starts empty", () => {
  const source = {
    ...base,
    status: "Scheduled",
    remote: true,
    version: "v1",
    localReview: true,
    accounts: ["ig", "fb", "backup", "lost"],
  };
  const copy = copyDraft(c, source);
  assert.deepEqual(copy, {
    caption: "Hello",
    media: ["a", "b"],
    status: "Draft",
    when: "",
    accounts: ["ig", "fb", "backup"],
  });
  assert.notEqual(copy.media, source.media);
  const drafts = startEditions(c, copy);
  assert.deepEqual(
    drafts.map((r) => [r.platform, r.accounts]),
    [
      ["instagram", ["ig", "backup"]],
      ["facebook", ["fb"]],
    ],
  );
  drafts[0].caption = "Rewritten caption";
  drafts[0].media.pop();
  assert.deepEqual(source.media, ["a", "b"]);
  assert.deepEqual(drafts[1].media, []);
  assert.equal(drafts[1].caption, "");
  assert.throws(() => copyDraft(c, { ...source, agencyOnly: true }), /Archive/);
  assert.throws(
    () => copyDraft(c, { ...source, accounts: ["archived"] }),
    /Archive/,
  );
});
test("Post details may display the exact scheduled import, not reuse it for editing or publishing", () => {
  const client = { ...c, profiles: ["profile"], matchState: "confirmed" };
  const url =
    "https://media.example.test/photo/asset?signature=abc%2Bdef&expires=123";
  const urls = [url, "https://media.example.test/second.jpeg"];
  client.posts = fromRemote(client, [
    {
      id: "post",
      updatedAt: "2026-12-25T00:00Z",
      status: "scheduled",
      scheduledFor: "2027-01-01T17:00Z",
      content: "Example",
      platforms: [
        { accountId: "ig", platform: "instagram", profileId: "profile" },
      ],
      mediaItems: urls.map((url) => ({ url })),
    },
  ]);
  const [post] = client.posts,
    agency = { agency: true, preview: false };
  const prior = structuredClone(client);
  assert.deepEqual(post.media, urls);
  assert.ok(savedPhotoDetails(client, structuredClone(post), agency, false));
  assert.ok(photoLink(url));
  assert.equal(assetInfo(client, url), null);
  assert.match(editionIssue(client, post), /verified library/);
  assert.match(publishIssue(client, post), /verified library/);
  assert.equal(
    savedPhotoDetails(client, copyDraft(client, post), agency, false),
    false,
  );
  for (const patch of [
    { id: "other" },
    { version: "stale" },
    { revision: 5 },
    { status: "Draft" },
    { remote: false },
    { agencyOnly: true },
    { localReview: true },
    { accounts: ["fb"] },
    { media: urls.toReversed() },
    { media: [url + "x", urls[1]] },
  ]) {
    const changed = { ...post, ...patch };
    assert.equal(savedPhotoDetails(client, changed, agency, false), false);
    assert.equal(
      savedPhotoDetails({ ...client, posts: [changed] }, post, agency, false),
      false,
    );
  }
  for (const patch of [
    { demo: true },
    { agencyOnly: true },
    { calendarCheck: {} },
    { matchState: "pending" },
    { posts: [] },
    { posts: [post, post] },
    { accounts: [] },
  ]) {
    assert.equal(
      savedPhotoDetails({ ...client, ...patch }, post, agency, false),
      false,
    );
  }
  for (const patch of [
    { preview: true },
    { agency: false },
    { reviewer: true },
  ]) {
    assert.equal(
      savedPhotoDetails(client, post, { ...agency, ...patch }, false),
      false,
    );
  }
  assert.equal(savedPhotoDetails(client, post, agency, true), false);
  for (const status of ["Draft", "In review", "Approved", "Published"]) {
    const current = { ...post, status };
    assert.equal(
      savedPhotoDetails(
        { ...client, posts: [current] },
        current,
        agency,
        false,
      ),
      status === "Published",
    );
  }
  assert.deepEqual(client, prior);
});
test("saved image previews exclude unsafe links, video, and local paths", () => {
  for (const url of [
    "http://media.example.test/post.png",
    "//media.example.test/p.jpg",
    "data:image/png;base64,AAAA",
    "https://",
    "https://localhost/photo",
    "https://127.0.0.1/photo",
    "https://[::1]/photo",
    "https://user:pass@media.example.test/image",
    "https://example.test:4000/p.jpg",
    "https://example.test/post.mp4?x=1",
    "/media/file.jpg",
    null,
    {},
  ])
    assert.equal(photoLink(url), false);
});
test("caption guidance counts Unicode code points, media reorder is non-mutating and bounded", () => {
  assert.equal(captionLength("Hi 🌵"), 4);
  assert.equal("🌵".repeat(7500).length, captionMax);
  assert.equal(captionLength("🌵".repeat(7501)), 7501);
  assert.ok("🌵".repeat(7501).length > captionMax);
  assert.deepEqual(moveMedia(base.media, 0, 1), ["b", "a"]);
  assert.deepEqual(moveMedia(base.media, 1, 1), ["a", "b"]);
  assert.deepEqual(moveMedia(base.media, 1, -1), ["b", "a"]);
  assert.deepEqual(base.media, ["a", "b"]);
});
test("moves preserve wall time, require real future slots, and reject gaps and folds", () => {
  const client = { ...c, posts: [base] };
  assert.equal(proposeMove(base, "2028-03-20").when, "2028-03-20T10:15");
  assert.equal(shiftDay("2028-03-10T15:20", 7), "2028-03-17T15:20");
  assert.equal(shiftDay("2028-02-28T09:00", 1), "2028-02-29T09:00");
  const change = (when) =>
    moveDates(client, [{ ...proposeMove(base), when }], now);
  for (const when of [
    "2028-03-12T02:30",
    "2028-11-05T01:30",
    "2028-01-01T07:00",
    "2028-04-31T10:00",
    "",
    base.when,
  ])
    assert.throws(() => change(when));
  assert.equal(change("2028-03-12T03:30")[0].when, "2028-03-12T03:30");
});
test("moves preflight all rows, allow swaps, ignore extra content and reset approvals", () => {
  const other = {
    ...base,
    id: "second",
    when: "2028-02-02T10:15",
    status: "Approved",
  };
  const client = { ...c, posts: [base, other] };
  const snapshot = structuredClone(client);
  const a = {
    ...proposeMove(base, "2028-02-02"),
    caption: "Do not change",
    status: "Scheduled",
  };
  const b = proposeMove(other, "2028-02-01");
  for (const rows of [
    [a],
    [a, a],
    [a, { ...b, revision: 3 }],
    [a, { ...b, version: "2" }],
    [a, { ...b, when: a.when }],
    [],
    Array(32).fill(a),
  ])
    assert.throws(() => moveDates(client, rows, now));
  const moved = moveDates(client, [a, b], now);
  assert.deepEqual(client, snapshot);
  assert.deepEqual(
    moved.map((p) => p.when),
    [other.when, base.when],
  );
  for (const p of moved) {
    assert.equal(p.status, "Draft");
    assert.equal(p.revision, 3);
    assert.equal(p.caption, base.caption);
    assert.equal(p.monthlyPlan, true);
    assert.ok(!p.reviewRequestedAt);
  }
});
test("spreading posts skips unchanged approvals and uses the displayed row number on error", () => {
  const approved = {
    ...base,
    id: "a",
    status: "Approved",
    when: "2028-02-05T09:00",
  };
  const posts = [approved, base];
  const index = new Map(posts.map((p) => [p.id, p]));
  const rows = [proposeMove(approved), proposeMove(base, "2028-02-06")];
  const changed = changedMoves(index, rows);
  assert.deepEqual(changed, [{ ...rows[1], displayNumber: 2 }]);
  const moved = moveDates({ ...c, posts }, changed, now);
  assert.equal(moved[0], approved);
  assert.equal(moved[1].status, "Draft");
  const submitted = JSON.parse(JSON.stringify(changed));
  const collision = { ...approved, id: "just-booked", when: submitted[0].when };
  assert.throws(
    () => moveDates({ ...c, posts: [...posts, collision] }, submitted, now),
    /Post 2: another post/,
  );
});
test("live, historic, terminal and cross-profile posts never qualify; collisions include unknown accounts", () => {
  for (const status of [
    "Published",
    "Publishing",
    "Partial",
    "Failed",
    "Cancelled",
    "Scheduled",
    "Unknown",
  ])
    assert.equal(canMove(c, { ...base, status }), false);
  for (const flag of ["agencyOnly", "remote"])
    assert.equal(canMove(c, { ...base, [flag]: true }), false);
  const proposal = proposeMove(base, "2028-02-10");
  const change = (accounts, remote = false) =>
    moveDates(
      {
        ...c,
        posts: [
          base,
          {
            ...base,
            id: "other",
            remote,
            when: proposal.when,
            status: "Scheduled",
            accounts,
          },
        ],
      },
      [proposal],
      now,
    );
  assert.throws(() => change([]), /already uses/);
  assert.throws(() => change(["ig"]), /already uses/);
  assert.throws(() => change(["ig", "retired"], true), /already uses/);
  assert.equal(change(["fb"])[0].when, proposal.when);
});
test("portable network drafts remain separate and date batches roll back on stale edits", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => delete globalThis.document,
  );
  const workspace = { clients: [structuredClone(c)] };
  const change = (action, input) =>
    portableRequest("/api/change/studio", { action, input }, workspace);
  workspace.clients[0].demo = true;
  const drafts = startEditions(
    c,
    copyDraft(c, {
      ...base,
      accounts: ["ig", "fb"],
      media: ["/bakery/1.webp"],
    }),
  );
  drafts[1].caption = "Facebook version";
  const saved = (await change("editions", { rows: drafts })).posts;
  assert.ok(saved[0].edition && saved[0].edition === saved[1].edition);
  assert.equal(saved.length, 2);
  assert.ok(saved.every((p) => !p.when && p.status === "Draft"));
  const rows = saved.map((p) => proposeMove(p, "2099-04-02"));
  await assert.rejects(
    change("move-dates", { rows: [rows[0], { ...rows[1], revision: -1 }] }),
  );
  assert.deepEqual(workspace.clients[0].posts, saved);
  const moved = await change("move-dates", { rows });
  assert.ok(
    moved.posts.every((p) => p.when === "2099-04-02T09:00" && p.revision === 2),
  );
  assert.equal(moved.posts[1].caption, "Facebook version");
});
