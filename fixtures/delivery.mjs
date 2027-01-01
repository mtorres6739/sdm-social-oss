// A small stateful Zernio for delivery tests. Posts live in a file, so a
// restarted or second server sees the same ones. The caption picks the fault.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = "mock-zernio.json";
const load = () =>
  existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { posts: [], keys: {} };
const json = (body, status = 200) => Response.json(body, { status });
const lost = () =>
  Promise.reject(
    Object.assign(new Error("The operation timed out"), {
      name: "TimeoutError",
    }),
  );
export const roster = (path) =>
  ({
    "/v2/profiles": [
      { id: "one", name: "Bakery", timezone: "America/New_York" },
    ],
    "/v2/accounts": ["facebook", "instagram"].map((platform) => ({
      id: "acct-" + platform,
      profileId: "one",
      platform,
      username: "bakery-" + platform,
      status: "connected",
    })),
    "/v2/posts": load().posts,
  })[path] || [];
// A login for another Zernio team sees neither the account nor the post.
const otherLogin = () => existsSync("mock-other-login");
export const account = (id) =>
  otherLogin()
    ? json({ error: { code: "account_not_found" } }, 404)
    : json({ data: { id } });
export function lookup(ref) {
  if (existsSync("mock-lookup-fails")) return json({ error: {} }, 503);
  return json({
    data: otherLogin() ? [] : load().posts.filter((p) => p.externalId === ref),
    pagination: { hasMore: false },
  });
}
function store(body, key) {
  const state = load();
  // One request per key. A late one with another body is refused, as a 422.
  if (state.keys[key]) return null;
  const post = {
    id: "zernio-" + (state.posts.length + 1),
    externalId: body.externalId,
    status: "scheduled",
    content: body.content,
    scheduledFor: body.scheduledFor,
    updatedAt: new Date().toISOString(),
    mediaItems: body.mediaItems,
    platforms: body.platforms.map((p, i) => ({
      ...p,
      id: "leg-" + (state.posts.length + 1) + "-" + i,
      profileId: "one",
      status: "pending",
      scheduledFor: body.scheduledFor,
    })),
  };
  state.posts.push(post);
  state.keys[key] = { body: JSON.stringify(body), id: post.id };
  writeFileSync(file, JSON.stringify(state));
  return post;
}
export async function create(body, headers) {
  process.send?.("mock-create");
  const key = headers.get("Idempotency-Key");
  const seen = load().keys[key];
  if (seen)
    return seen.body === JSON.stringify(body)
      ? json({ data: load().posts.find((p) => p.id === seen.id) }, 201)
      : json({ error: { code: "idempotency_key_reused" } }, 422);
  if (/^Refused/.test(body.content))
    return json(
      {
        error: { code: "duplicate_content", message: "Already posted today." },
      },
      409,
    );
  if (/^Key is spent/.test(body.content)) {
    const state = load();
    state.keys[key] = { body: "something else" };
    writeFileSync(file, JSON.stringify(state));
    return lost();
  }
  if (/^Broken/.test(body.content)) return json({ error: {} }, 500);
  if (/^Never arrives/.test(body.content)) return lost();
  // The request is still running on Zernio's side when SDM gives up.
  if (/^Arrives late/.test(body.content)) {
    writeFileSync("mock-late.json", JSON.stringify([body, key]));
    return lost();
  }
  const post = store(body, key);
  if (/^Lost answer/.test(body.content)) return lost();
  if (/^Unreadable/.test(body.content))
    return new Response("<html>", { status: 201 });
  if (/^Crash/.test(body.content)) {
    process.send?.("mock-stored");
    return new Promise(() => {});
  }
  if (/^Slow/.test(body.content))
    await new Promise((resolve) => setTimeout(resolve, 400));
  return json({ data: post }, 201);
}
export function arrive(cwd) {
  const cwdFile = cwd + "/mock-late.json";
  const [body, key] = JSON.parse(readFileSync(cwdFile, "utf8"));
  const before = process.cwd();
  process.chdir(cwd);
  try {
    return store(body, key);
  } finally {
    process.chdir(before);
  }
}
