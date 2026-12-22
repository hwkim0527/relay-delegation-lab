# Contributing to YesMyAgent

The easiest place to start is a decision you found hard to make. Did you know who would see the result? Was it clear whether you had one check left? We welcome reports in English and Korean.

- [Report a confusing interaction](https://github.com/hwkim0527/relay-delegation-lab/issues/new?template=usability.yml) with the exact step, language and expected result.
- For a change to the rules, use [the proposal template](proposals/000-template.md). Include an allowed and a denied case, the information shared with each party, and how to undo the action.
- For a sensitive concern, use [private reporting](SECURITY.md). Never include a real customer record, phone number, credential or active QR pass.

## Local workflow

Fork the repository and create a branch for one change. Use Node.js 24 and run these commands from the repository root.

```sh
npm ci --ignore-scripts
npm run format
npm run check
npm test
npm run build:demo
node examples/showtime.ts
```

For a browser change, run `npm start` and try the same scenario in English and Korean. Check keyboard focus, larger text and a narrow screen. You can run the optional walkthrough with Python, Playwright and Chrome installed.

```sh
python -m pip install playwright
python tests/browser.py
```

The walkthrough updates screenshots under `docs/images/`. Include only intentional image changes. For a change to the server, run `node examples/bank.mjs` against the local demo.

For the static demo, serve only the generated `dist/` directory on localhost. Set `RELAY_URL` to its English start URL before running `python tests/browser.py`. This writes screenshots to `tmp/demo-images/` and leaves the README images alone. Verify that a new tab starts with an empty activity log and that reload clears a completed request.

For a change to the cloud portal, its database rules or the agent key tool, also run the checks in [apps/portal](apps/portal/README.md). They use local emulators and need no Firebase account.

## Open a pull request

Keep code identifiers and developer documentation in English. Add both English and Korean text for new controls. Preserve the user's ability to approve a task separately from disclosure. Test rejection and revocation as well as success.

Explain the user-visible change, the checks you ran, and any remaining uncertainty. The maintainer reviews changes before merging. A merge does not authorize deployment to a public server.
