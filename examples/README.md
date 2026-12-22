# Five ways to explore delegation

[YesMyAgent home](../README.md) · [API fields and limits](../spec/README.md)

Use Node.js 24. The engine example runs directly from a clone. The browser and HTTP examples need `npm ci --ignore-scripts` followed by `npm start`. Use fictional data throughout.

## 1. Change a permission in code

Run `node examples/showtime.ts` and open [the example](showtime.ts). The owner wants the start time of R-204. The example tests a cancellation request against the same grant.

```ts
const check = proof(grant, "theater-0001");
const wrong = verify(session, { ...check, action: "show.cancel" }, now + 1001);
```

Try changing `action: "show.cancel"` to `subject: "R-205"`. The check should still be blocked. The next authorized read should still succeed. The `proof` helper supplies fixture fields. It does not sign anything.

## 2. Inspect a bank receipt over HTTP

Leave the server running. From the project root, open another terminal and run the [client](bank.mjs).

```sh
node examples/bank.mjs
```

```text
Bank check → received
Retry → replayed
Receipt → filing.status verified
```

The client starts a separate demo session, approves a one-time filing check, presents the request twice and reads back the original receipt. It never prints the session cookie. The browser will not display this separate session's records.

| Field | Example | Why it matters |
| --- | --- | --- |
| `id` | Generated grant ID | Selects the reviewed task. |
| `op` | `bank-demo-001` | Identifies one attempt, including retries. |
| `agent`, `org`, `account` | Values from the bank fixture | Bind the simulated parties. |
| `subject`, `action` | `B-017`, `filing.status` | Limit what can be read. |

Use a new operation ID for a new action. A receipt proves only what the simulation recorded. No real financial data is involved.

## 3. Withdraw consent without revoking the task

Open the theater request, choose five checks, enable sharing and approve. Close the result, open the active delegation and choose **Withdraw sharing consent**. Reopen it. Observe the difference between a remaining balance and permission to disclose. Revoke the grant when finished.

<img src="../docs/images/review.png" alt="English approval card, with an independent unchecked sharing decision" width="390">

## 4. Compare a phone code and a QR pass

In **Phone inquiry**, create a pass, fill the demo code and choose the other customer. The check fails. Choose the original customer, then confirm sharing as the owner.

In **QR check-in**, create a pass and use **Scan QR** to decode the displayed image in the same browser. You can also choose a saved image of that active pass. Decline the final request. The pass was read, but no verification receipt was created. Neither workflow involves a real phone call or camera.

## 5. Race 100 requests

Run the HTTP test on its own. It starts a temporary loopback server on another port and stops it when the test ends.

```sh
node --test tests/http.test.ts
```

The test expects exactly one verified response and 99 blocked responses. All 100 attempts use different operation IDs. Compare this with the bank example, where the second submission uses the original ID.
