import test from "node:test";
import assert from "node:assert/strict";
import {
  clientSummary,
  priority,
  nextAction,
  endsWithin,
} from "./client/summary.js";
import {
  duplicateIndexes,
  monthPlan,
  monthlyConflict,
  generateMonth,
  localSlot,
  readiness,
  sampleCaptions,
} from "./client/planning.js";

const now = new Date("2030-03-01T05:30:00Z");
const client = {
  id: "one",
  name: "Alpha",
  zone: "America/New_York",
  profiles: [],
  accounts: [{ id: "x", status: "connected", platform: "facebook" }],
  posts: [],
  services: "Products, Events",
};
const settings = {
  month: "2030-03",
  hour: "09:00",
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  target: 12,
};
const post = (when, status = "Scheduled") => ({
  when,
  status,
  caption: "New arrivals",
  accounts: ["x"],
});

test("coverage counts future posts and distinct days, never archives or review dates", () => {
  const posts = [
    post("2030-03-01T00:30"),
    post("2030-03-01T01:00"),
    post("2030-03-01T01:30"),
    post("2030-03-07T23:59"),
    post("2030-03-08T00:00"),
    post("2030-03-15T00:00"),
    post("2030-03-31T00:00"),
    post("2030-03-02T10:00", "Approved"),
    post(""),
    post("2030-03-10T02:15"),
    { ...post("2030-03-03T03:00"), remote: true, accounts: ["retired"] },
    { ...post("2030-03-02T10:00"), agencyOnly: true },
  ];
  const rows = clientSummary(
    [
      { ...client, posts },
      { ...client, agencyOnly: true },
      { ...client, demo: true },
    ],
    now,
  );
  assert.equal(rows.length, 1);
  const [x] = rows;
  assert.equal(x.counts.Scheduled, 9);
  assert.deepEqual(x.schedule.coverage, {
    7: { posts: 3, days: 2 },
    14: { posts: 4, days: 3 },
    30: { posts: 5, days: 4 },
  });
  assert.equal(x.schedule.unverified, 3);
  assert.equal(x.schedule.last, "2030-03-31");
  assert.equal(x.schedule.next, "2030-03-01");
  assert.doesNotMatch(JSON.stringify(x), /New arrivals|retired/);
});
test("unknown timezone is not a confirmed gap, failures and partials route to All posts", () => {
  const [x, bad] = clientSummary([client, { ...client, zone: "nowhere" }], now);
  assert.equal(bad.schedule, null);
  assert.deepEqual(nextAction(x, 7), ["Plan month", "Calendar", "", "month"]);
  for (const status of ["Failed", "Partial"]) {
    const issue = { ...x, counts: { [status]: 1, Approved: 1 } };
    assert.ok(priority(issue, 7) < priority(x, 7));
    assert.deepEqual(nextAction(issue, 7).slice(1), ["All posts", status]);
  }
});
test("client-local month excludes occupied dates and respects target, shortfalls and clock changes", () => {
  const c = {
    ...client,
    posts: [
      post("2030-03-02T17:00", "Draft"),
      post("2030-03-04T15:00", "In review"),
      post("2030-03-01T08:00", "Cancelled"),
      post("2030-03-06T09:00", "Approved"),
    ],
  };
  const plan = monthPlan(c, settings, now);
  assert.equal(plan.existing, 3);
  assert.equal(plan.dates.length, 9);
  assert.equal(plan.dates[0], "2030-03-01T09:00");
  assert.equal(plan.dates.at(-1), "2030-03-31T09:00");
  assert.ok(
    ["02", "04", "06"].every(
      (day) => !plan.available.includes("2030-03-" + day + "T09:00"),
    ),
  );
  assert.equal(monthPlan(c, { ...settings, target: 1 }, now).dates.length, 0);
  const sparse = monthPlan(
    c,
    { ...settings, weekdays: [7], hour: "02:30" },
    now,
  );
  assert.equal(sparse.dates.length, 4);
  assert.equal(sparse.shortfall, 5);
  assert.equal(localSlot("2030-11-03T01:30", c.zone), null);
  assert.equal(monthPlan(c, { ...settings, month: "2030-02" }, now), null);
  assert.equal(monthPlan(c, { ...settings, target: 32 }, now), null);
  assert.equal(
    monthPlan(c, { ...settings, hour: "00:30" }, now).dates[0],
    "2030-03-03T00:30",
  );
});
test("month save checks current data, duplicates and disconnected accounts before inserting", () => {
  const { dates } = monthPlan(client, settings, now);
  assert.match(
    sampleCaptions(client, "Signs", dates, "Encourage inquiries")[0],
    /Signs.*invite a question/,
  );
  const rows = sampleCaptions(client, "", dates).map((caption, i) => ({
    ...post(dates[i]),
    caption,
  }));
  const verify = (c, r = rows, review = false) =>
    monthlyConflict(c, settings, r, review, now);
  assert.equal(verify(client), "");
  const archived = {
    ...client,
    posts: [
      { ...rows[0], agencyOnly: true },
      { ...rows[2], remote: true, accounts: ["removed"] },
    ],
  };
  assert.deepEqual(monthPlan(archived, settings, now).dates, dates);
  assert.equal(verify(archived), "");
  assert.equal(verify(client, rows.slice(1)), "");
  assert.match(verify({ ...client, posts: [post(rows[0].when)] }), /changed/);
  assert.match(verify(client, [rows[0], rows[0]]), /changed/);
  assert.match(
    verify(client, [{ ...rows[0], when: "2030-04-01T09:00" }]),
    /changed/,
  );
  assert.match(verify(client, [rows[0]], true), /bracketed/);
  assert.match(
    verify(client, [{ ...rows[1], accounts: [] }], true),
    /connected/,
  );
  assert.equal(verify(client, [rows[1]], true), "");
  assert.equal(verify(client, [{ ...rows[0], accounts: [] }], false), "");
  assert.match(verify({ ...client, accounts: [] }), /Reconnect/);
  assert.deepEqual(
    [
      ...duplicateIndexes(
        [post("")],
        [{ caption: " New   ARRIVALS " }, { caption: "A" }, { caption: "Ａ" }],
      ),
    ],
    [0, 2],
  );
});
test("ending schedules exclude gaps, unverified dates and clients with more coverage", () => {
  const [ends, continues, unknown, gap] = clientSummary(
    [
      { ...client, posts: [post("2030-03-06T09:00")] },
      {
        ...client,
        posts: [post("2030-03-06T09:00"), post("2030-03-12T09:00")],
      },
      { ...client, posts: [post("2030-03-06T09:00"), post("")] },
      client,
    ],
    now,
  );
  assert.equal(endsWithin(ends, 7), true);
  assert.equal(endsWithin(continues, 7), false);
  assert.equal(endsWithin(continues, 14), true);
  assert.equal(endsWithin(unknown, 14), false);
  assert.equal(endsWithin(gap, 7), false);
  assert.ok(priority(ends, 7) < priority(continues, 7));
  assert.equal(nextAction(ends, 7)[3], "month");
});
test("monthly AI caps batches, retains partial results and never automatically retries", async () => {
  const dates = Array.from({ length: 16 }, (_, i) => String(i));
  const lengths = [];
  const full = await generateMonth(
    dates,
    async (part) => {
      lengths.push(part.length);
      return part;
    },
    () => {},
  );
  assert.deepEqual(lengths, [7, 7, 2]);
  assert.deepEqual(full, { captions: dates, incomplete: false });
  for (const reason of ["failure", "short"]) {
    let calls = 0;
    const partial = await generateMonth(
      dates,
      async (part) => {
        if (++calls === 1) return part;
        if (reason === "short") return ["extra"];
        throw Error("unavailable");
      },
      () => {},
    );
    assert.equal(calls, 2);
    assert.equal(partial.incomplete, true);
    assert.equal(partial.captions.length, 16);
    assert.deepEqual(partial.captions.slice(0, 7), dates.slice(0, 7));
    assert.equal(partial.captions[7], reason === "short" ? "extra" : "");
    assert.equal(partial.captions[15], "");
  }
});

test("readiness rejects past, near, ambiguous and disconnected schedules, not content-only approvals", () => {
  const check = (when, accounts = ["x"]) =>
    readiness(client, { when, accounts }, now.getTime());
  assert.deepEqual(check("", []), { needsTime: true, needsChannel: true });
  assert.deepEqual(check("2030-03-01T00:32"), {
    needsTime: false,
    needsChannel: false,
  });
  assert.equal(check("2030-03-01T00:31").needsTime, true);
  assert.equal(check("2030-02-28T19:31").needsTime, true);
  assert.equal(check("2030-11-03T01:30").needsTime, true);
  assert.equal(check("2030-03-01T00:32", ["x", "old"]).needsChannel, true);
  assert.equal(
    readiness(
      { ...client, zone: "invalid" },
      post("2030-03-01T00:32"),
      now.getTime(),
    ).needsTime,
    true,
  );
});

test("approved but unready counts only actionable approvals and links to Approved", () => {
  const approved = post("2030-03-12T10:30", "Approved");
  const [x] = clientSummary(
    [
      {
        ...client,
        posts: [
          approved,
          { ...approved, when: "" },
          { ...approved, accounts: [] },
          { ...approved, when: "", agencyOnly: true },
          post("", "Draft"),
        ],
      },
    ],
    now,
  );
  assert.equal(x.counts.Approved, 3);
  assert.equal(x.unready, 2);
  assert.deepEqual(nextAction(x, 14), [
    "Check approved",
    "Approvals",
    "Approved",
  ]);
});
test("100 clients: simultaneous local-day boundaries don't mix zones or leak post content", () => {
  const clients = Array.from({ length: 100 }, (_, i) => ({
    ...client,
    id: String(i),
    zone: i % 2 ? "America/Phoenix" : "America/New_York",
    posts: [post("2030-03-07T09:00"), post("2030-03-02T12:00")],
  }));
  const rows = clientSummary(clients, now);
  assert.equal(rows.length, 100);
  assert.equal(
    rows.filter((x) => x.schedule.coverage[7].days === 1).length,
    50,
  );
  assert.equal(
    rows.filter((x) => x.schedule.coverage[7].days === 2).length,
    50,
  );
  assert.ok(
    rows.every((x) => x.schedule.coverage[14].days === 2 && !("posts" in x)),
  );
});

test("monthly response blanks keep caption dates in place and stop before the next batch", async () => {
  const dates = Array.from({ length: 9 }, (_, i) => String(i));
  let calls = 0;
  const result = await generateMonth(
    dates,
    async () => {
      calls++;
      return ["First", "", "Third", "4", "5", "6", "7"];
    },
    () => {},
  );
  assert.equal(calls, 1);
  assert.deepEqual(result, {
    captions: ["First", "", "Third", "4", "5", "6", "7", "", ""],
    incomplete: true,
  });
});

test("portable and hosted practice imports protect pending drafts, never auto-schedule and recheck dates", async () => {
  globalThis.document = { getElementById: () => null };
  const { portableRequest } = await import("./client/portable.js").finally(
    () => {
      delete globalThis.document;
    },
  );
  const workspace = { clients: [structuredClone({ ...client, demo: true })] };
  const change = (action, input) =>
    portableRequest("/api/change/one", { action, input }, workspace);
  const monthly = { ...settings, month: "2099-04", target: 4 };
  const row = {
    caption: "Visit [our store]",
    when: "2099-04-08T09:00",
    accounts: ["x"],
  };
  await assert.rejects(
    change("import", { rows: [row], monthly, review: true }),
    /bracketed/,
  );
  await assert.rejects(
    change("import", {
      rows: [row, { ...row, when: "2099-04-10T09:00" }],
      monthly,
      review: false,
    }),
    /repeats/,
  );
  assert.equal(workspace.clients[0].posts.length, 0);
  const draft = (
    await change("import", { rows: [row], monthly, review: false })
  ).posts[0];
  assert.equal(draft.status, "Draft");
  await assert.rejects(change("schedule", draft), /Approve/);
  await assert.rejects(change("review", draft), /bracketed/);
  await assert.rejects(change("approve", draft), /bracketed/);
  const corrected = { ...draft, caption: "Visit our store." };
  const reviewed = (await change("review", corrected)).posts[0];
  assert.equal(reviewed.status, "In review");
  await assert.rejects(
    change("import", {
      rows: [{ ...row, caption: "New" }],
      monthly,
      review: true,
    }),
    /changed/,
  );
  const approved = (await change("approve", reviewed)).posts[0];
  assert.equal(approved.status, "Approved");
  const saved = (
    await change("schedule", { ...approved, caption: "Not approved" })
  ).posts[0];
  assert.equal(saved.status, "Scheduled");
  assert.equal(saved.caption, corrected.caption);
  assert.equal(workspace.clients[0].posts.length, 1);
});
