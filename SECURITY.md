# Security

## Report a problem

Please **don't open a public issue** for a vulnerability. On GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. Include the version or commit, steps to reproduce and the likely impact. Use made-up data, never a real client's.

Fixes go to the latest version on `main`. Older versions are not maintained separately.

## If you run SDM Social

- Set a long, unique `AGENCY_PASSWORD` and serve the app over HTTPS.
- Without a password, development mode gives full agency access. It only answers on your own computer. Don't pass `--lan` on a network you don't trust.
- Treat `private/` and the database as confidential. They hold client posts, photos and sharing links. Provider sign-ins are encrypted with a key derived from the agency password.
- Never commit `private/`, `plugins/`, `.env` or an exported agency HTML file. `npm run check:public` catches the common mistakes.
- Sharing links work for anyone who has them until they expire or you revoke them.
