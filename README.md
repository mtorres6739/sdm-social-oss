# SDM Social

**Plan, review and schedule social posts for many clients from one place.** SDM Social is a free, self-hosted app for agencies and freelancers, built to work with [Zernio](https://zernio.com), the service that connects to social networks and publishes. The idea: managing 100 clients should feel like managing one agency, not logging into 100 separate accounts.

> **Beta.** Automated tests cover the Zernio connection with simulated replies, but this version hasn't been confirmed with a live account yet. Before you use it for clients, run the [short test](docs/ZERNIO.md#4-test-before-you-rely-on-it) with an account of your own, and [tell us](https://github.com/mtorres6739/sdm-social-oss/issues) what you find.

![The agency dashboard, showing what needs attention across all clients](docs/images/dashboard.png)

## What it does

- **One dashboard for every client.** See failed posts, late reviews and empty calendars first, most urgent at the top.
- **A calendar per client**, in that client's own time zone, with drag-and-drop planning.
- **A version for each network.** Start with one post and get a separate caption length, style and image size for each of 11 networks. You edit and approve each one.
- **Simple client approvals.** Send a private review link. Clients approve or ask for changes without an account.
- **Images in the editor.** Reuse a client's image bank, upload, enlarge to check details, or make branded graphics.
- **Monthly prep and reports.** Fill next month's gaps with drafts and export a report of what was published.

The app prepares work; **people approve it**. Nothing is approved, scheduled or published on its own.

|                                                                      |                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------- |
| ![A month of posts on the client calendar](docs/images/calendar.png) | ![One post adapted for several networks](docs/images/platforms.png) |

## Try it in two minutes

You need [Node](https://nodejs.org) 22.24 or newer on macOS or Linux. On Windows, use [WSL](https://learn.microsoft.com/windows/wsl/install). No accounts or keys are required.

```bash
git clone https://github.com/mtorres6739/sdm-social-oss.git
cd sdm-social-oss
npm install
npm run dev
```

Open <http://localhost:5173> and choose **Calendar**. You'll see Sunny Side Bakery, a practice client with a month of sample posts. Edit, approve and schedule as much as you like: practice posts never go anywhere.

## Use it with real accounts

**You need a Zernio account to schedule real posts.** SDM Social is where you plan and approve; Zernio connects to the networks and publishes. You pay Zernio directly for the social accounts you connect, and the first two are free as of December 2026. ZUOPS is optional.

| Service                      | What it's for                                         | Needed?                         |
| ---------------------------- | ----------------------------------------------------- | ------------------------------- |
| [Zernio](https://zernio.com) | Connects social accounts, imports posts and publishes | **Yes**, to schedule real posts |
| [ZUOPS](https://zuops.com)   | Client workspaces, brand details and AI captions      | Optional                        |

The dashboard walks you through it:

1. **Set a password.**
2. **Connect Zernio** and approve access.
3. **Add your clients**, or import the profiles you already have in Zernio. Add your own business the same way.
4. **Connect their social accounts.** Sign in yourself, or send the client a private link.

**[Follow the Zernio setup guide](docs/ZERNIO.md)** for each step, inviting clients, a safe test and a list of which Zernio features the app uses.

SDM Social is independent and not affiliated with Zernio or ZUOPS.

To run it for a team, follow the [deployment guide](docs/DEPLOYMENT.md) for Vercel or your own server.

## Make it yours

Copy `.env.example` to `.env` and set what you need. The basics:

| Setting              | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| `AGENCY_PASSWORD`    | Agency sign-in. Required in production.                             |
| `AGENCY_NAME`        | Your agency's name on the sign-in page, sidebar and connection page |
| `OPERATOR_NAME`      | The name shown in the sidebar                                       |
| `AGENCY_HOME_CLIENT` | The client to open first                                            |
| `AGENCY_TIME_ZONE`   | Used when a client has no time zone, such as `America/Chicago`      |

Replace `client/public/mark.svg` to use your own icon. Every setting is listed in the [deployment guide](docs/DEPLOYMENT.md#settings).

## Good to know

- **One agency per installation.** Everyone at the agency shares one password. There are no separate staff accounts yet.
- **Real clients need Zernio.** Each one is linked to a profile there. Without Zernio, you have the practice client only.
- **Video is for planning and review only.** Live scheduling supports photos and text.
- **TikTok, Pinterest, YouTube and Snapchat** posts can be planned and approved here, but you have to create the final post in Zernio.
- **Reports show saved publishing activity**, not reach, clicks or engagement.
- **AI illustrations** need a desktop Chrome browser with on-device AI. AI captions need ZUOPS. Everything else works without AI.
- Network limits change. Check important posts on the network itself.

## Learn more

- [Zernio setup](docs/ZERNIO.md): connect real accounts and test safely
- [User guide](docs/USER-GUIDE.md): every screen, step by step
- [Deployment guide](docs/DEPLOYMENT.md): Vercel, your own server, settings and backups
- [Architecture](docs/ARCHITECTURE.md): how the code is organized
- [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md)

## License

[Apache 2.0](LICENSE). You can use, change and sell it, including commercially, as long as you keep the notices. The license doesn't cover project or company names and logos: see [TRADEMARKS.md](TRADEMARKS.md) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
