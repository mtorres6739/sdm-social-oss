# Deployment guide

Choose one:

|              | Vercel                  | Your own server                            |
| ------------ | ----------------------- | ------------------------------------------ |
| Storage      | A Postgres database     | The `private/` folder on a persistent disk |
| Upload limit | About 4 MB per file     | 12 MB per photo                            |
| Good for     | No server to look after | Full control                               |

## Vercel

1. **Import your copy of the repository** in Vercel. Keep the default settings; `vercel.json` handles the build and routing.
2. **Set `AGENCY_PASSWORD`** for Production as a sensitive variable. Use a long, unique password. Set `AGENCY_NAME` too.
3. **Attach a Postgres database** and set `DATABASE_URL` (or `POSTGRES_URL`) to its pooled connection. The app creates its own `sdm_social` schema, so the database user needs permission to do that. Use a separate database and password for preview deployments.
4. **Redeploy, then sign in.** Without a database, visitors only get the practice client and nobody can sign in.
5. **Connect Zernio** in Settings by following the [Zernio setup guide](ZERNIO.md).

Check that a private window can't read your data: `https://your-site/api/agency/clients` should be refused.

### Background website import

This optional feature reads clients' websites through ZUOPS to fill in brand details. Set `CRON_SECRET` to a random string to turn it on.

`vercel.json` runs it once a day, the most a Vercel Hobby plan allows. Each run reads up to four websites, and a request expires after seven days. On a paid plan you can run it more often by changing the schedule, for example to `0 12,14,16,18,20,22 * * *`.

## Your own server

You need Node 22.24 or newer, a persistent disk and HTTPS through a reverse proxy.

```bash
npm ci
npm run build
cp .env.example .env    # set AGENCY_PASSWORD and AGENCY_NAME
npm start
```

- The app listens on port 5173. Change it with `PORT`. Add `-- --loopback` to accept connections only from a proxy on the same machine.
- If your proxy changes the host name, set `APP_ORIGIN` to the exact public address, such as `https://social.example.com`, with no slash at the end. Provider sign-in returns to `/api/auth/zernio/callback` and `/api/auth/zuops/callback`.
- **Run one copy only.** Two servers writing to the same `private/` folder will lose changes.

## Local development

`npm run dev` needs no password and gives full agency access, so it only answers on your own computer. To open it from a phone on a network you trust, run `npm run dev -- --lan`.

## Settings

Set these in `.env` or in Vercel's environment variables. None may start with `VITE_`, which would make them public.

| Setting                           | Default         | What it does                                                                                      |
| --------------------------------- | --------------- | ------------------------------------------------------------------------------------------------- |
| `AGENCY_PASSWORD`                 | none            | Agency sign-in. Required in production, unless you set a password in Settings on your own server. |
| `AGENCY_NAME`                     | Your agency     | Shown on the sign-in page, sidebar and connection page                                            |
| `OPERATOR_NAME`                   | Agency operator | Shown in the sidebar                                                                              |
| `AGENCY_HOME_CLIENT`              | none            | Exact name of the client to open on the first sign-in                                             |
| `AGENCY_TIME_ZONE`                | UTC             | For clients with no time zone of their own                                                        |
| `CONNECT_PORTAL_URL`              | none            | An `https` page where you already collect client connections                                      |
| `DATABASE_URL` or `POSTGRES_URL`  | none            | Vercel storage                                                                                    |
| `ZERNIO_API_KEY`, `ZUOPS_API_KEY` | none            | Use keys instead of signing in from Settings. Need `AGENCY_PASSWORD`.                             |
| `CRON_SECRET`                     | none            | Turns on the background website import on Vercel                                                  |
| `APP_ORIGIN`                      | detected        | Exact public address, if a proxy changes it                                                       |
| `PORT`                            | 5173            | Port for your own server                                                                          |

### Businesses with different names

Clients are matched by name when they're first imported. If a business is called "Oak" in Zernio and "Oak & Pine" in ZUOPS, create `private/aliases.json`:

```json
{ "Oak": "Oak & Pine" }
```

You still confirm each match in the app before anything is shared.

## Backups and passwords

- Back up `private/` or the database, and store the backup securely. It holds client posts, photos and sharing links.
- Provider sign-ins are encrypted with a key made from the agency password. **If you change the password, reconnect the providers.**
- On your own server, sign in once after a restart to unlock saved provider connections, unless `AGENCY_PASSWORD` is set.

## Single-file copies

`npm run build:practice` creates `index.html`, a practice version that works without a server.

`node portable-build.mjs --agency` turns a saved import in `private/` into `private/SDM-Social.html`, an offline copy of your agency. **It contains every client's posts and isn't encrypted.** Don't share or publish it. It doesn't sync, publish or save changes back.
