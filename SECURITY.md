# Reporting a security concern

YesMyAgent is a simulation. The public demo runs in your browser. Use fictional data and keep the optional local server bound to loopback. Read the [risk review](docs/risk-review.md) for the assumptions behind this demo.

Please use [GitHub private vulnerability reporting](https://github.com/hwkim0527/relay-delegation-lab/security/advisories/new) for sensitive findings. Include the commit, expected behavior, impact and a minimal example using fictional records. Leave out live credentials, session cookies, customer details and active pass values.

Avoid posting suspected vulnerabilities in issues or pull requests. If the private form is unavailable, open an issue requesting a private contact channel without describing the finding.

If the local API has been exposed, stop the server. This clears the in-memory database. YesMyAgent is a prototype with no production support agreement.
