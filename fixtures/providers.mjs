// The isolated server used by workflow.test.js must never call a real service.
import * as delivery from "./delivery.mjs";
import assert from "node:assert/strict";
import { matchingRoster } from "./matching.mjs";
import { createHash } from "node:crypto";

// An interrupted test worker cannot run t.after. Never outlive its IPC channel.
if (process.send) {
  process.once("disconnect", () => process.exit(0));
  if (!process.connected) process.exit(0);
}
// Hold the first successful decode until the test has attempted a concurrent sync.
// Only the isolated child sees this flag; no timing assumptions or live calls.
if (process.env.SDM_TEST_IMAGE_GATE === "1" && process.send) {
  const { default: sharp } = await import("sharp");
  const original = sharp.prototype.toBuffer;
  sharp.prototype.toBuffer = async function (...args) {
    const bytes = await original.apply(this, args);
    sharp.prototype.toBuffer = original;
    await new Promise((resolve) => {
      process.once("message", resolve);
      process.send("image-ready");
    });
    return bytes;
  };
}
const createdProfiles = [];
globalThis.fetch = async function (url, options = {}) {
  if (process.env.SDM_TEST_TRACE === "1" && process.send)
    process.send("mock-fetch");
  const req = new Request(url, options);
  const { hostname, pathname } = new URL(req.url);
  if (
    process.env.SDM_TEST_SYNC_GATE === "1" &&
    process.send &&
    pathname === "/v2/profiles"
  ) {
    delete process.env.SDM_TEST_SYNC_GATE;
    await new Promise((resolve) => {
      process.once("message", resolve);
      process.send("sync-ready");
    });
  }
  const json = Response.json;
  if (["zuops.com", "zernio.com"].includes(hostname)) {
    if (pathname.endsWith("/register")) {
      const meta = await req.json();
      assert.equal(meta.token_endpoint_auth_method, "none");
      return json({ client_id: "local-test-client" }, { status: 201 });
    }
    if (pathname.endsWith("/token")) {
      const args = new URLSearchParams(await req.text());
      assert.equal(args.get("client_id"), "local-test-client");
      assert.equal(
        createHash("sha256")
          .update(args.get("code_verifier"))
          .digest("base64url"),
        args.get("code"),
      );
      return json({
        access_token: "test-access-token",
        expires_in: 900,
        token_type: "Bearer",
      });
    }
    if (pathname.endsWith("/revoke"))
      return new Response(null, { status: 200 });
  }
  if (
    hostname === "media-test.invalid" &&
    pathname === "/signed" &&
    req.method === "PUT"
  ) {
    assert.equal(req.headers.get("content-type"), "image/jpeg");
    return new Response(null, { status: 200 });
  }
  if (hostname === "api.zernio.com") {
    if (
      !["Bearer test-access-token", "Bearer test-private-key"].includes(
        req.headers.get("authorization"),
      )
    )
      return json({ error: { message: "Access denied" } }, { status: 401 });
    // SDM looks up its own reference before and after creating a post.
    if (
      req.method === "GET" &&
      pathname === "/v2/posts" &&
      new URL(req.url).searchParams.has("externalId")
    ) {
      process.send?.("mock-lookup");
      if (process.env.SDM_DELIVERY !== "1") return json({ data: [] });
      return delivery.lookup(new URL(req.url).searchParams.get("externalId"));
    }
    if (process.env.SDM_DELIVERY === "1") {
      if (req.method === "GET" && pathname.startsWith("/v2/accounts/"))
        return delivery.account(pathname.split("/").at(-1));
      if (req.method === "POST" && pathname === "/v2/posts")
        return delivery.create(await req.json(), req.headers);
      if (req.method === "GET")
        return json({ data: delivery.roster(pathname) });
    }
    if (process.env.SDM_MATCHING_FIXTURE === "1" && req.method === "GET") {
      const rows = matchingRoster()[pathname.replace(/^\/v2\//, "")];
      if (Array.isArray(rows)) return json({ data: rows });
    }
    if (pathname === "/v2/profiles" && req.method === "POST") {
      const { name, timezone } = await req.json();
      assert.ok(timezone);
      if (name === "Taken Name")
        return json(
          { error: { message: "A profile with this name already exists." } },
          { status: 409 },
        );
      if (name === "Lost Reply") return json({});
      createdProfiles.push({ id: "added", name, timezone });
      return json(createdProfiles.at(-1), { status: 201 });
    }
    if (pathname === "/v2/profiles")
      return json({
        data: [{ id: "one", name: "Acme" }, ...createdProfiles],
      });
    if (req.method === "GET") {
      const only = new URL(req.url).searchParams.get("profileId");
      const added = {
        id: "added-page",
        platform: "facebook",
        profileId: "added",
        username: "harborcoffee",
        status: "connected",
      };
      if (pathname === "/v2/accounts" && only === "added")
        return json({ data: [added] });
      if (pathname === "/v2/accounts")
        return json({
          data: [
            {
              id: "instagram",
              platform: "instagram",
              profileId: "one",
              status: "connected",
            },
            ...(createdProfiles.length ? [added] : []),
          ],
        });
      if (pathname === "/v2/connections/invites") return json({ data: [] });
      if (pathname === "/v2/posts")
        return json({
          data: [
            {
              id: "boundary",
              status: "published",
              scheduledFor: "2025-12-01T05:30:00Z",
              platforms: [
                {
                  profileId: "one",
                  accountId: "instagram",
                  platform: "instagram",
                },
              ],
            },
          ],
        });
    }
    if (
      /^\/v2\/posts\/image-(replace|append|changed|moved|published|ambiguous|bad-get|bad-receipt)$/.test(
        pathname,
      )
    ) {
      const id = pathname.split("/").pop();
      const content = "Synthetic update",
        mediaItems = [{ url: "https://media.example.test/img?sig=fixture" }];
      if (req.method === "GET")
        return json({
          id,
          content,
          mediaItems: id === "image-bad-get" ? [{}] : mediaItems,
          status: id === "image-published" ? "published" : "scheduled",
          updatedAt: id === "image-changed" ? "v2" : "v1",
          scheduledFor: "2098-05-07T11:30:00Z",
          platforms: [
            {
              accountId: "linkedin",
              platform: "linkedin",
              profileId: id === "image-moved" ? "other" : "one",
            },
          ],
        });
      assert.equal(req.method, "PATCH");
      assert.ok(
        [
          "image-replace",
          "image-append",
          "image-ambiguous",
          "image-bad-receipt",
        ].includes(id),
      );
      assert.deepEqual(await req.json(), { isDraft: true });
      assert.match(
        req.headers.get("Idempotency-Key"),
        /^image-draft-[a-f0-9]{64}$/,
      );
      return json({
        id,
        platforms: [
          { accountId: "linkedin", platform: "linkedin", profileId: "one" },
        ],
        mediaItems: id === "image-bad-receipt" ? [{}] : mediaItems,
        content: id === "image-ambiguous" ? "Changed in flight" : content,
        status: "draft",
        updatedAt: "v2",
      });
    }
    if (pathname === "/v2/media/uploads" && req.method === "POST") {
      const b = await req.json();
      assert.equal(b.contentType, "image/jpeg");
      assert.ok(b.size > 0);
      return json({
        data: { id: "fixture", uploadUrl: "https://media-test.invalid/signed" },
      });
    }
    if (
      pathname === "/v2/media/uploads/fixture/complete" &&
      req.method === "POST"
    )
      return json({ data: { url: "https://media-test.invalid/photo.jpg" } });
    if (pathname === "/v2/posts" && req.method === "POST") {
      const body = await req.json();
      const network = new Map([
        ["Local test", "instagram"],
        ["IG studio version", "instagram"],
        ["FB studio version", "facebook"],
      ]).get(body.content);
      assert.ok(network, "Unexpected caption in mock publish request");
      assert.deepEqual(
        body.mediaItems,
        network === "instagram"
          ? [{ type: "image", url: "https://media-test.invalid/photo.jpg" }]
          : [],
      );
      assert.deepEqual(body.platforms, [
        { accountId: network, platform: network },
      ]);
      assert.deepEqual(Object.keys(body).sort(), [
        "content",
        "externalId",
        "isDraft",
        "mediaItems",
        "platforms",
        "scheduledFor",
      ]);
      assert.ok(body.scheduledFor.endsWith("Z"));
      assert.equal(body.isDraft, false);
      assert.ok(req.headers.get("Idempotency-Key"));
      return json({
        id: body.content === "Local test" ? "new-post" : "version-" + network,
        status: "scheduled",
        updatedAt: new Date().toISOString(),
      });
    }
    if (pathname === "/v2/connections/invites" && req.method === "POST")
      return json({ inviteUrl: "https://example.org/invitation" });
  }
  const zuopsKey =
    hostname === "api.zuops.com" && pathname === "/functions/v1/mcp-server";
  if (zuopsKey || (hostname === "zuops.com" && pathname === "/mcp")) {
    assert.equal(
      req.headers.get("authorization"),
      zuopsKey ? "Bearer test-zuops-key" : "Bearer test-access-token",
    );
    if (req.method !== "POST") return new Response(null, { status: 405 });
    const { method, id, params } = await req.json();
    const reply = (result) => json({ id, jsonrpc: "2.0", result });
    if (method === "initialize")
      return reply({
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "Test", version: "1" },
      });
    if (method === "notifications/initialized")
      return new Response(null, { status: 202 });
    if (method === "tools/call") {
      const result = (data) =>
        reply({
          content: [
            { type: "text", text: JSON.stringify({ success: true, data }) },
          ],
        });
      if (params.name === "list_workspaces")
        return result({
          workspaces: [
            { id: "a", name: "Acme LLC", timezone: "America/New_York" },
          ],
        });
      if (params.name === "list_brands")
        return result({
          brands: [{ name: "Acme", website: "https://example.com" }],
        });
      assert.equal(params.arguments.workspace_id, "a");
      if (
        params.name === "social_posting" &&
        params.arguments.action === "read_website"
      ) {
        assert.equal(params.arguments.start, false);
        assert.equal(params.arguments.website, "https://example.com");
        return result({ ok: true });
      }
      if (params.name === "social_posting")
        return result({
          website: { url: "https://example.org", status: "ready" },
          knows: {
            voice: "Helpful",
            offerings: ["Lighting", "Ceiling fans"],
            summary: "Electricians",
          },
        });
      if (params.name === "google_business")
        return result({
          profiles: [
            {
              workspace_id: "a",
              location_title: "Acme Central",
              location_address: "Main Street",
            },
          ],
        });
      if (params.name === "social_studio") {
        assert.match(params.arguments.brief, /Ceiling fans/);
        assert.match(params.arguments.brief, /Acme Central/);
        for (const phrase of [
          "Homeowners",
          "Phoenix",
          "Book an estimate.",
          "Risk free",
          "Verify license numbers.",
        ])
          assert.ok(params.arguments.brief.includes(phrase));
        if (params.arguments.count === 4)
          return result({
            posts: [
              { caption: "a".repeat(14999) + "🌵" },
              { caption: "b".repeat(30001) },
              { caption: "Third" },
              { caption: "Fourth" },
            ],
          });
        if (params.arguments.count === 3)
          return result({
            posts: [
              { caption: "First" },
              { caption: "  " },
              { caption: "Third" },
            ],
          });
        return result({ posts: [{ caption: "A test caption" }] });
      }
    }
  }
  throw Error("Unexpected provider request in isolated test");
};
