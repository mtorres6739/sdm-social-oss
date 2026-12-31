// Synthetic provider payloads only, shared by isolated API and manual QA.
export function matchingRoster() {
  const workspaces = [
    {
      id: "east",
      name: "Juniper Studio",
      timezone: "America/New_York",
      website: "https://east.example.test",
    },
    {
      id: "west",
      name: "Juniper Studio LLC",
      timezone: "America/Phoenix",
      website: "https://west.example.test",
    },
  ];
  const profiles = [
    { id: "p1", name: "Juniper Studio" },
    { id: "p2", name: "Juniper Studio LLC" },
  ];
  const accounts = profiles.map((p, i) => ({
    id: "a" + (i + 1),
    profileId: p.id,
    platform: i ? "facebook" : "instagram",
    displayName: i ? "Juniper West" : "Juniper East",
    username: i ? "west_studio" : "east_studio",
    status: "connected",
  }));
  const platforms = accounts.map(({ id, profileId, platform }) => ({
    accountId: id,
    profileId,
    platform,
  }));
  return {
    workspaces,
    profiles,
    accounts,
    historyImportedAt: "2026-12-01T12:00:00Z",
    posts: [
      ...platforms.map((channel, i) => ({
        id: "remote" + (i + 1),
        status: "published",
        content: i ? "West content" : "East content",
        scheduledFor: "2026-12-01T05:15:00Z",
        platforms: [channel],
        updatedAt: "v1",
      })),
      {
        id: "mixed",
        status: "published",
        scheduledFor: "2026-11-10T20:00:00Z",
        content: "Combined",
        platforms,
      },
      {
        id: "remote-draft",
        status: "draft",
        content: "Original west",
        updatedAt: "v3",
        platforms: [platforms[1]],
      },
      {
        id: "retired",
        status: "published",
        content: "Unmatched",
        scheduledFor: "2026-11-03T10:00:00Z",
        platforms: [{ ...platforms[1], accountId: "retired-id" }],
      },
    ],
    "connections/invites": [
      {
        profileId: "p2",
        platform: "facebook",
        inviteUrl: "https://example.org/invitation",
        status: "revoked",
      },
    ],
  };
}
export function withLocalEdits(db) {
  const east = db.clients.find((c) => c.id === "east");
  const west = db.clients.find((c) => c.id === "west");
  const old = east.posts.find((p) => p.id === "remote-draft");
  Object.assign(old, {
    localReview: true,
    caption: "Internal edit",
    note: "Local decision",
    revision: 3,
  });
  east.posts.push({
    id: "local-draft",
    status: "Approved",
    accounts: ["a2"],
    when: "2026-11-07T12:00",
    caption: "Local-only planning",
    revision: 7,
    media: [],
  });
  east.library = ["/media/abc-1.jpg"];
  east.services = "East services";
  west.services = "West services";
  for (const c of [east, west]) {
    for (const field of ["link", "reviewerLink", "connectLink"])
      c[field] = {
        token: c.id + field.toLowerCase(),
        expires: Date.now() + 3600000,
      };
    c.connectUrl = "https://example.org/previous";
    c.invites = [{ url: "https://example.org/old" }];
  }
  return db;
}
