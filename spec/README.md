# YesMyAgent sandbox contract · v1

Use only the loopback origin printed by the server. Visiting the root sets an HttpOnly, SameSite=Strict demo cookie. The same session simulates all roles. JSON responses from the controller include demo state for the UI. Never give an external verifier access to this controller.

## Follow one request

1. POST `/v1/requests` with `{"kind":"show"}` or `{"kind":"bank"}`. For phone or QR use `/v1/codes`. Only the kind is accepted. Who, where, action and target come from the server template.
2. Review the returned grant. POST `/v1/requests/{id}/decision` with `{"allow":true,"count":1,"consent":true}`. Only showtime permits 5. False consent leaves a valid grant without disclosure. Decline with `{"allow":false}`.
3. POST `/v1/verifications` using the exact grant ID, fresh operation ID (`op`), agent, org, account, subject and action. These are fictional fixtures, not authentication. For phone include the one-time code and simulated customer suffix. QR uses the opaque decoded value. Handoffs always require a second owner decision. The operation ID that presents a valid code is bound to that handoff, and the code cannot be used again. After the owner confirms, retry with the same `op`. Any other operation, or a different customer, is blocked.
4. A waiting response requires explicit consent via the decision endpoint before retrying. No response, a blocked decision or a mismatch means no business action. A successful response contains a result and receipt. An identical successful operation replay returns only the original receipt. Never execute the operation again.
5. GET `/v1/verifications/{op}` retrieves a receipt. GET `/v1/audit-events` lists owner events. POST `/v1/mandates/{id}/withdraw` withdraws disclosure consent. POST `/v1/mandates/{id}/revoke` ends an open grant. POST `/v1/mandates/revoke-all` stops requests until simulated setup completes.

Other local controls include `GET /v1/state`, `POST /v1/agents/link`, `POST /v1/institutions/{id}/link`, `POST /v1/company` and `POST /v1/reset`. All POSTs require JSON. The default profile has completed onboarding. Restart setup through Settings to simulate a new device.

## Limits

| Task | Subject | Duration | Uses | Additional constraint |
| --- | --- | --- | --- | --- |
| show.time | R-204 | 30 minutes or 24 hours | 1 or 5 | Selected linked agent |
| filing.status | B-017 | 30 minutes | 1 | Finance role and 1–10 daily checks in KST |
| plan.inquiry | Basic | 10 minutes | 1 | Registered mock customer, code and owner confirmation |
| queue.status | Q-105 | 2 minutes | 1 | QR and owner confirmation |

Review and deferred consent each have a five-minute ceiling. Waiting never extends a deadline. Three invalid handoff attempts close the grant. Three owner declines for a linked AI within 24 hours pause new requests for 24 hours after the third decline. A receipt already issued cannot be undone. There is no payment or re-delegation action.

## Conceptual mapping, not protocol support

| Local concept | Related reference | Gap before integration |
| --- | --- | --- |
| Owner decision | [WebAuthn](https://www.w3.org/TR/webauthn-2/) and [CIBA](https://openid.net/specs/openid-client-initiated-backchannel-authentication-core-1_0.html) | Simulated approval. Bind a fresh authentication to the reviewed terms. |
| Agent and scope | [KYA-OS](https://blog.identity.foundation/why-dif-said-yes-to-mcp-i/) and [RAR](https://www.rfc-editor.org/rfc/rfc9396.html) | Fixtures must be replaced by verified identity and structured grants. |
| Request binding | [DPoP](https://www.rfc-editor.org/rfc/rfc9449.html) | No possession proof today. Independently validate the authorized action and target. |
| Intent | [AP2 and Verifiable Intent](https://fidoalliance.org/fido-alliance-to-develop-standards-for-trusted-ai-agent-interactions/) | Compare issuer, limitations and expiry only. YesMyAgent has no payment mandate. |
| Record and issuer | [W3C VC 2.0](https://www.w3.org/TR/vc-data-model-2.0/) | No interoperable signed credential or trust registry. |
| Organization | [GLEIF vLEI](https://www.gleif.org/en/organizational-identity/lei-vlei/the-verifiable-lei-vlei) | A local switch simulates a finance role. |
