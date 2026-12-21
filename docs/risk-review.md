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

## 공개 전 확인

모든 역할이 한 브라우저에 있습니다. 실제 개인정보를 넣지 마세요. 기관과 협의하기 전에 실명·회사 권한 확인, 승인 내용과 기기 인증의 연결, 기관 단말 인증, 영수증 대조, 보관·삭제 근거를 다시 설계해야 합니다. 음성은 설치된 기기 음성에 따라 품질이 달라집니다.
