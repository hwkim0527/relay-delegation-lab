# Reporting a security concern

This repository holds two things with different risks. Read the [risk review](docs/risk-review.md) for both.

- **Simulation** — The public demo runs in your browser. Use fictional data and keep the optional local server bound to loopback.
- **Cloud portal pilot** — [apps/portal](apps/portal/README.md) has real accounts and stores records in Firebase. It has not had an independent security review. If an agent's private key may have leaked, stop that agent in the portal first, then report.

Please use [GitHub private vulnerability reporting](https://github.com/hwkim0527/relay-delegation-lab/security/advisories/new) for sensitive findings. Include the commit, expected behavior, impact and a minimal example using fictional records. Leave out live credentials, session cookies, customer details and active pass values.

Avoid posting suspected vulnerabilities in issues or pull requests. If the private form is unavailable, open an issue requesting a private contact channel without describing the finding.

If the local API has been exposed, stop the server. This clears the in-memory database. YesMyAgent has no production support agreement.
