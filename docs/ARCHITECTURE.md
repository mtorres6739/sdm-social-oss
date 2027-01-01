# Architecture

SDM Social is one Express server and one React app. It runs as a normal Node process, or as a single Vercel function.

```
Browser (client/)  ──►  server.js  ──►  providers.js  ──►  Zernio, ZUOPS
                           │
                           └──►  private/ on disk, or Postgres (hosted.js)
```

## Where things are

| Files                                                                                    | Purpose                                                                          |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `server.js`                                                                              | Routes, sessions, access checks and saving                                       |
| `hosted.js`, `api/sdm.js`, `database-tls.js`                                             | Vercel entry point and Postgres storage                                          |
| `agency-auth.js`                                                                         | Provider sign-in                                                                 |
| `providers.js`                                                                           | Every call to Zernio and ZUOPS, and turning their records into clients and posts |
| `client-setup.js`, `client/Onboarding.jsx`                                               | Adding a client, connecting accounts and the setup steps                         |
| `delivery.js`                                                                            | Sending an approved post exactly once, and recovering from lost answers          |
| `branding.js`                                                                            | Agency name and other display settings                                           |
| `profile-matches.js`, `sync-impact.js`                                                   | Which business owns which profile, and what a sync will change                   |
| `calendar-agent.js`, `account-health.js`, `reviewer.js`                                  | Limited views for held calendars, health checks and client reviewers             |
| `content-prep.js`, `approval-center.js`, `follow-up.js`, `scheduling.js`, `execution.js` | The agency work queues                                                           |
| `post-media.js`                                                                          | Checks uploaded photos and videos                                                |
| `client/entry.js` → `client/app.jsx`                                                     | Sign-in page, then the app                                                       |
| `client/network-rules.js`, `client/platform-copy.js`                                     | Limits, writing style and image size for each network                            |
| `client/editions.js`, `client/network-additions.js`                                      | Linked versions of one post                                                      |
| `client/portable.js`, `portable-build.mjs`                                               | Practice mode and single-file copies                                             |
| `fixtures/`                                                                              | Fake providers and an isolated server for tests                                  |

Code in `client/` that doesn't touch the browser is shared with the server, so both apply the same rules.

## Who can see what

| Access          | Can do                                                    |
| --------------- | --------------------------------------------------------- |
| Agency session  | Everything                                                |
| Editor link     | One client: create, edit, approve and delete local drafts |
| Review link     | One client: see pending posts, approve or ask for changes |
| Connection link | One client: account names and invitations only            |
| Practice        | The sample bakery, saved only in the browser tab          |

Each request resolves its scope in `server.js`. Links expire after 14 days. `forAgencyOnly()` in `client/planning.js` hides posts that span several businesses or lost their accounts.

## Rules to keep

- **Changes are all or nothing.** Build the new version of a client in memory, check it, check access again, then save with `commitClient()`.
- **Edits name the version they changed.** Requests carry the post's revision and provider version. If either is out of date, refuse the change.
- **Editing approved content removes its approval.** Scheduling uses the exact approved version.
- **A post reaches Zernio at most once.** `delivery.js` saves a claim before the first request, and every attempt carries the same reference. An unclear answer locks the post until Zernio is checked.
- **A lost reply is not a failure.** Work queues save a receipt, so the app can look up what happened instead of sending again.
- **Names are not proof.** `profile-matches.js` pauses a client until someone confirms ownership and a sync agrees.
- **Times belong to the client.** Posts store local wall time in the client's zone. Reject missing and repeated times around clock changes.
- **Media must belong to the client.** Before approval or scheduling, confirm that one client owns the file and that its bytes haven't changed. Never fetch an arbitrary external image.
- **Read-only screens stay read-only.** Dashboards, health checks and reports use saved data and never contact a provider.

## Data

A client holds its accounts, posts, image library and brand guide. Your own server keeps everything in `private/state.json.gz` plus `private/media/`. Vercel stores the same data in one Postgres table, using a transaction for each change.

Posts imported from Zernio have `remote: true`. Editing one creates a local copy for review (`localReview`) and leaves the live post alone until someone schedules the new version.

## Tests

`npm test` uses Node's test runner. API tests start a real server in a temporary folder with `fixtures/isolated-api.mjs`. It blocks real provider calls and can count attempted ones, so a test can prove that a read-only screen made none.

There are no automated browser tests yet. Check visible changes by hand, on wide and narrow screens.
