# YesMyAgent cloud portal · pilot

Separate accounts for a person, an institution and an operator. A person registers an agent's public key, an institution asks the agent to sign one request, and the person approves it. The institution then gets one check, and both keep a receipt. Read [how the proof works and what it does not prove](../../spec/agent-proof.md).

[한국어 안내](README.ko.md) · The [browser simulation](https://hwkim0527.github.io/relay-delegation-lab/) needs no account and shares no data with this portal.

> **Pilot.** It has not had an independent security review. Use it with people who agreed to take part, and keep names, account numbers and customer data out of it.

## Follow a request

**Go to request** focuses the first card that needs your answer. The member has 30 minutes to respond. Approving the task without disclosure starts a five-minute consent window. Once the member allows disclosure, the institution has five minutes to check. Each card shows its current deadline and remaining time. The server enforces the deadline.

**Stop this agent** blocks all unfinished checks for that agent. The portal also revokes its open requests in the member's latest 100 loaded records so the desk sees the change. Older cards or a disconnected desk can show a previous status until expiry. Completed receipts remain available.

## Try it on your computer

You need Node.js 24, Java 11 or later, Python with Playwright, and Chrome. No Firebase project or account is used.

```sh
cd apps/portal
npm ci --ignore-scripts
npm test              # database rules, allowed and denied cases
npm run test:browser  # three accounts and a real agent key, in Chrome
```

## Run your own

Publish before you enable sign-in, so nobody can register against older pages or rules.

1. Create a Firebase project on the free Spark plan. Add a Firestore database and a web app.
2. Copy `web.config.example.json` to `web.config.json` and fill it in. `contact` is shown to members as the place to ask for deletion. Git ignores this file.
3. Sign in with `gcloud auth login`, then compare and publish.

   ```sh
   npm run publish:portal            # shows differences, changes nothing
   npm run publish:portal -- --yes   # rules, indexes, then pages
   ```

   The script stops if the project has billing enabled. If you prefer the Firebase CLI, `npm run build` and `npx firebase deploy --project <id>` use the same files.

4. In **Authentication**, choose **Get started**, then enable **Email/Password** and save. Leave email link sign-in off.
5. Open the portal, create your account and verify the email. Copy **My member ID**, then make yourself the operator.

   ```sh
   npm run operator -- <member ID>
   npm run operator -- <member ID> --yes
   ```

The operator reviews institutions. Confirm the applicant's employment and authority through a channel you already trust before approving. The portal cannot do that for you.

## Records

| Collection      | Contents                                                             | Who can read it     |
| --------------- | -------------------------------------------------------------------- | ------------------- |
| `agents`        | Name, public key, state                                              | Owner               |
| `institutions`  | Name, type, contact email, state                                     | Applicant, operator |
| `grants`        | Parties, task, proof, state, times. Agent name and key after consent | Both parties        |
| `receipts`      | One per spent check, with the proof and key                          | Both parties        |
| `control/owner` | Operator's member ID                                                 | Operator            |

Nothing is deleted automatically. Handle deletion requests in the Firebase console and decide a retention period before inviting anyone outside your test group.
