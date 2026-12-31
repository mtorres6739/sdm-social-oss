# Contributing

Thanks for helping. For anything bigger than a small fix, open an issue first so we can agree on the approach.

## Set up

You need Node 22.24 or newer on macOS, Linux or WSL.

```bash
npm install
npm run dev      # http://localhost:5173, practice data, no accounts needed
npm test
```

`npm run test:watch` reruns the tests as you edit.

## Before you open a pull request

```bash
npm run format
npm test
npm run build
npm run check:public
```

Add a test for each behavior you change. For visible changes, include a screenshot and check a narrow window as well as a wide one.

## Rules that protect clients

This app handles other businesses' accounts, so a few rules are strict:

- **Use made-up data only.** No real client names, captions, account IDs, screenshots or exports, even in an issue.
- **Never contact a real provider from a test.** Use `fixtures/providers.mjs`, which intercepts requests.
- **People approve, the app prepares.** Nothing may approve, schedule, publish or message a client automatically.
- **Don't guess ownership.** Two businesses can share a name. A match needs explicit confirmation.
- **Don't retry an uncertain change.** If a provider's reply is lost, check the result before trying again.
- **Keep access narrow.** A client's link must never reveal another client, agency notes or credentials.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains where these rules live in the code.

## License

By contributing, you agree that your work is licensed under the [Apache License 2.0](LICENSE), as described in section 5 of the license.
