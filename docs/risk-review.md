# Initial risk review

**Decision** — Use fictional data only. Keep the HTTP API on loopback. The public demo serves static files and runs the same rules in memory in each tab. Visitors can change their own browser state. Never rely on a demo receipt as evidence of legal authority. This is a design review without an independent audit.

| Failure | Demo behavior | Before a real pilot |
| --- | --- | --- |
| Agent misstates the task | Fixed templates, unselected sharing, independent revoke controls | Authenticated provider, immutable approved terms, independent policy enforcement |
| Wrong account or agent | Compare exact simulated identifiers | Real proof of possession, issuer trust and verified account pairing |
| Unexpected phone or QR prompt | Limited lifetime, matching fixture, explicit owner decision, no AI identity assertion | Authenticate the terminal and correlate the session on both devices. Evaluate phishing and relay risk using [RFC 10027](https://www.rfc-editor.org/rfc/rfc10027.html). |
| Multiple uses or lost response | Receipt replay within a session. SQLite transactions apply only to the local server. Reloading the web demo clears its session. | Institution-side deduplication, durable recovery and reconciliation |
| False or missing receipt | Simulated reconciliation flags locally inconsistent records | Separate ledgers, independent integrity checks, alerting and an incident owner |
| Compromised browser or server | All roles share one simulation. A local operator can change settings and reset state. | Separate principals and sessions, access controls, rate limits, secure deployment and operational review |
| Excess data | Fictional fixtures, local speech and image decode, memory-only records | Document data flows, lawful basis, recipients, retention and deletion with each partner |
| User misunderstands scope | Readable limits, decline, large type, optional voice | Test with real people, diverse devices, assistive technologies and both languages |

No real provider, call, QR terminal, external voice service, legal signature or banking integration is involved. The QR value is a temporary locator in a single session. The demo cannot establish the legal owner of an AI model. Test results concern the local state machine only.

## Cloud portal pilot

The table above describes the simulation. The [portal](../apps/portal/README.md) has separate accounts, so its risks differ. This is also a design review without an independent audit.

| Failure | What the pilot does | What remains |
| --- | --- | --- |
| Someone poses as the agent | The agent signs each request with a registered key. The owner's page hides approval when the signature does not match. | A copied private key works until the owner stops the agent. Keep keys in hardware or an operating system key store. |
| An institution skips the signature check | The institution's page verifies before offering the check, and the receipt keeps the proof for the owner to verify again. | Firestore rules cannot verify signatures. Institutions should verify in their own system. |
| A false institution signs up | The operator approves each one, and can suspend it. | The operator must confirm employment and authority outside the portal. |
| The agent is tricked into signing | The tool signs only a challenge for its own registration, and shows the institution and task. The owner still decides. | An agent may summarize the request wrongly. The owner should read the portal, not the agent's message. |
| Stolen member password | Verified email, session ends with the browser tab. | No passkey or second factor. Required before any task with real consequences. |
| Records kept too long | Minimal fields, visible to the two parties only. | No automatic deletion. Decide retention, legal basis and a contact before inviting the public. |
| The operator or cloud project is misused | One operator, set outside the portal. | The project owner can read and change every record. There is no independent log. |

## 공개 전 확인

가상 데모에서는 모든 역할이 한 브라우저에 있습니다. 실제 개인정보를 넣지 마세요. 기관과 협의하기 전에 실명·회사 권한 확인, 승인 내용과 기기 인증의 연결, 기관 단말 인증, 영수증 대조, 보관·삭제 근거를 다시 설계해야 합니다. 음성은 설치된 기기 음성에 따라 품질이 달라집니다.

클라우드 포털은 계정을 분리하고 AI의 서명을 확인하지만 외부 보안 검토를 받지 않았습니다. 일반에 공개하기 전에 개인정보 처리 근거와 보관 기간, 삭제 창구를 정하고, 결과가 큰 업무에는 패스키 같은 추가 인증을 넣어야 합니다.
