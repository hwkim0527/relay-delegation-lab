# Relay · AI Delegation Lab

[![Checks](https://github.com/hwkim0527/relay-delegation-lab/actions/workflows/checks.yml/badge.svg)](https://github.com/hwkim0527/relay-delegation-lab/actions/workflows/checks.yml)
[![License Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[한국어](README.ko.md) · [Examples](examples/README.md) · [Protocol](spec/README.md) · [Contribute](CONTRIBUTING.md)

**“What time does my show start?”** An agent needs permission to read one booking. Should it also be able to cancel it? What if the theater loses the response and asks again?

Relay lets you run that experiment locally. Approve a task, decide whether to share the verification result, then watch what happens when the agent changes the task or retries a spent grant.

**No model, API key, or cloud account required.** The browser simulates the owner, agent, and institution with fictional data. Relay is a prototype for exploring authorization decisions. Keep it on loopback and use test data only.

## Try it in a terminal

With **Node.js 24**, clone the repo and run the [five-step example](examples/showtime.ts). This example uses only Node built-ins and the local policy engine.

```sh
git clone https://github.com/hwkim0527/relay-delegation-lab.git
cd relay-delegation-lab
node examples/showtime.ts
```

```text
1. Share later    → waiting   · 1 use left
2. Cancel booking → blocked   · 1 use left
3. Read showtime  → verified  · 19:30
4. Retry same ID  → replayed  · original receipt only
5. New request    → blocked   · 0 uses left
```

A denied action leaves the grant intact. A successful check spends it once. Retrying with the same operation ID returns the receipt without disclosing the showtime again.

## Try it in a browser

From the same directory, install the locked dependencies and start the demo.

```sh
npm ci --ignore-scripts
npm start
```

Open [http://127.0.0.1:4176/](http://127.0.0.1:4176/). The demo starts with a linked fictional account. You can change the port with the `PORT` environment variable.

![Relay workspace with a theater booking, a business filing, a phone inquiry and a front desk QR check](docs/images/workspace.png)

### Can you approve a task without sharing the result?

1. Choose **Review request**. Read the institution, task, booking ID, and limit.
2. Leave sharing unchecked and choose **Approve**. The grant exists, but the theater cannot answer yet.
3. Choose **Review sharing**, check the box, then **Confirm sharing**. The start time appears. Find the receipt under **Activity**.

For a second run, select **5 checks · 24h** and approve sharing. Use **Check again**, then revoke the remaining checks. Compare the activity log with the number of receipts.

| Experiment | Change one thing | Expected behavior |
| --- | --- | --- |
| Company authority | Disable the finance role in **Settings** and save. | The filing check stops for manager review. No message leaves the demo. |
| Phone inquiry | Enter the correct code with the other demo customer. | The desk gets no confirmation. |
| QR handoff | Scan the displayed pass and decline the owner prompt. | Scanning alone cannot authorize the inquiry. |
| Accessibility | Switch to Korean, enlarge the card with **Aa**, then use the speaker. | The selected limit and consent state stay in place. Speech uses an installed voice if available. |

See [step-by-step recipes and a runnable API client](examples/README.md) for more experiments.

## What the experiment models

```mermaid
sequenceDiagram
    participant A as Simulated agent
    participant O as Owner
    participant I as Institution
    participant R as Relay
    A->>O: Ask to read booking R-204
    O->>R: Approve the task and choose sharing
    I->>R: Check scope and operation ID
    alt Sharing withheld
        R-->>I: Waiting, no use spent
    else Valid, unspent grant
        R-->>I: Verify, consume once and return receipt
    else Scope mismatch or expired
        R-->>I: Blocked
    end
```

The [TypeScript engine](packages/verifier/engine.ts) checks a fixed template, the simulated actor, consent, expiry, and remaining uses. The [HTTP adapter](apps/server/main.ts) groups each state update in a SQLite transaction. The [race test](tests/http.test.ts) submits 100 concurrent checks for one use and expects exactly one success.

All roles share one browser session. Agent identifiers are fixtures. There is no real identity proof, passkey enrollment, bank connection, or legal delegation. A phone or QR pass links an inquiry to a confirmation without identifying the AI. Read the [trust boundaries](docs/risk-review.md) and [protocol notes](spec/README.md) before adapting the code.

**Reset** in Settings clears the simulated records. Stopping the server clears the in-memory database. Idle sessions expire after 24 hours. The browser keeps language and text size preferences.

## Help improve Relay

A useful contribution can be as small as one confusing sentence or one missing test.

- **Design and accessibility** — Try the approval flow using only a keyboard. [Report the step that made you hesitate](https://github.com/hwkim0527/relay-delegation-lab/issues/new?template=usability.yml).
- **Policy and testing** — Pick a permission boundary and write an allowed case next to a denied one. Start in [rules.test.ts](tests/rules.test.ts).
- **Languages** — Suggest a translation that preserves the distinction between granting a task and sharing its result. Include the original text and a back-translation.

Read [CONTRIBUTING.md](CONTRIBUTING.md) for local checks and [SECURITY.md](SECURITY.md) for private reporting. All product and service names in the examples are illustrative. No affiliation is implied.

## License

Relay is licensed under the [Apache License 2.0](LICENSE). You can use and modify it without license fees or royalties, including in commercial and closed-source products. You do not have to publish your changes.

If you redistribute Relay or a derivative, include the license, clearly mark modified files, and retain the applicable notices described in Section 4. Third-party dependencies keep their own licenses.
