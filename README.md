# YesMyAgent · AI Delegation Lab

**Let an AI agent check a showtime once without giving it permission to cancel the booking.**

YesMyAgent is a TypeScript playground for AI delegation. Approve the task, decide separately whether to share the verification result, and inspect the receipt.

**[Try the live demo →](https://hwkim0527.github.io/relay-delegation-lab/?lang=en)** · [한국어로 체험하기](https://hwkim0527.github.io/relay-delegation-lab/?lang=ko) · No install, sign-in, or API key

[![Checks](https://github.com/hwkim0527/relay-delegation-lab/actions/workflows/checks.yml/badge.svg)](https://github.com/hwkim0527/relay-delegation-lab/actions/workflows/checks.yml)
[![License Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[한국어](README.ko.md) · [Examples](examples/README.md) · [Protocol](spec/README.md) · [Contribute](CONTRIBUTING.md)

[![YesMyAgent live demo. Approving a showtime check leaves one use available. After separate consent, the theater returns 7:30 PM and a receipt with zero uses left.](docs/images/yesmyagent-demo.gif)](https://hwkim0527.github.io/relay-delegation-lab/?lang=en)

*15-second walkthrough recorded in the [web demo](https://hwkim0527.github.io/relay-delegation-lab/?lang=en) · [Still image](docs/images/workspace.png) · [See the cancellation rule in code](examples/showtime.ts)*

## Try your first delegation

1. [Open YesMyAgent](https://hwkim0527.github.io/relay-delegation-lab/?lang=en) and choose **Review request** for booking R-204.
2. Leave sharing unchecked and choose **Approve**. The agent has permission, but the theater still withholds the showtime.
3. Choose **Review sharing**, check the box, then **Confirm sharing**. You'll see **7:30 PM**. Open **Activity** to find the receipt.

The demo runs in your tab with fictional accounts. Use test data only. Reload to clear the session. You can also try a company filing, a phone inquiry, and a QR check-in.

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

## Run the local server

From the same directory, install the locked dependencies and start the demo.

```sh
npm ci --ignore-scripts
npm start
```

Open [http://127.0.0.1:4176/](http://127.0.0.1:4176/). The demo starts with a linked fictional account. You can change the port with the `PORT` environment variable.

## More experiments in either demo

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
    participant R as YesMyAgent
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

In the simulation, all roles share one browser session. Agent identifiers are fixtures. There is no real identity proof, passkey enrollment, bank connection, or legal delegation. A phone or QR pass links an inquiry to a confirmation without identifying the AI. Read the [trust boundaries](docs/risk-review.md) and [protocol notes](spec/README.md) before adapting the code.

**Reset demo** in Settings clears the simulated records. The [web demo](apps/demo/session.js) uses the same rules in a separate in-memory session per tab. It makes no API calls. The optional local server uses SQLite, clears its database on shutdown, and expires idle sessions after 24 hours. Keep that server on loopback. The browser can remember language and text size preferences.

## From simulation to real accounts

The [cloud portal](apps/portal/README.md) is a separate pilot with real sign-in. A member registers an agent's public key, the agent signs one institution request, and the member approves it. The institution can check it once, and both sides keep a receipt with the signature. Its source, database rules and tests are here so you can run it on your computer or in your own free Firebase project.

It proves that an agent holds a registered key and that its owner agreed. It does not prove legal identity or which model is running. See [agent proof](spec/agent-proof.md).

## Help improve YesMyAgent

A useful contribution can be as small as one confusing sentence or one missing test.

- **Design and accessibility** — Try the approval flow using only a keyboard. [Report the step that made you hesitate](https://github.com/hwkim0527/relay-delegation-lab/issues/new?template=usability.yml).
- **Policy and testing** — Pick a permission boundary and write an allowed case next to a denied one. Start in [rules.test.ts](tests/rules.test.ts).
- **Languages** — Suggest a translation that preserves the distinction between granting a task and sharing its result. Include the original text and a back-translation.

Read [CONTRIBUTING.md](CONTRIBUTING.md) for local checks and [SECURITY.md](SECURITY.md) for private reporting. All product and service names in the examples are illustrative. No affiliation is implied.

## License

YesMyAgent is licensed under the [Apache License 2.0](LICENSE). You can use and modify it without license fees or royalties, including in commercial and closed-source products. You do not have to publish your changes.

If you redistribute YesMyAgent or a derivative, include the license, clearly mark modified files, and retain the applicable notices described in Section 4. Third-party dependencies keep their own licenses.

See the bundled licenses and third-party notices for the [portal](https://yesmyagent-portal-0527.web.app/licenses.txt) and the [practice demo](https://hwkim0527.github.io/relay-delegation-lab/licenses.txt). The standalone `agent.mjs` download includes the full license.

The software license does not promise perpetual free hosting or support. Section 6 reserves trademark rights except for limited uses such as describing the origin of the work. See sections 7–9 and applicable law for warranties and liability.
