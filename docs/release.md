# Release checklist

YesMyAgent ships as a static browser demo and an optional local server. Keep the HTTP server on loopback and use fictional data in both modes.

## Every source update

- Review the staged paths. Exclude planning files, dependency folders, temporary captures, sessions, private paths and credentials.
- Verify a clean install, formatting, type checks, the rule suite, the HTTP race and both examples.
- Inspect interface changes at mobile and desktop widths in both languages.
- Confirm owner review, license status, dependency terms and private reporting. Keep release notes and a known-good commit.

## Before any real pilot

- Test comprehension and completion time with at least five people. Ask each person to identify the recipient, the authorized task and how to revoke it.
- Agree with the institution on trusted identity providers, proof of possession, separate parties, data retention, disputes and incident response.
- Review [risks and missing controls](risk-review.md), privacy, accessibility, applicable law and standards.
- Obtain separate approval for external deployment. Do not expose the demo server.

For local rollback, stop the server and install the previous reviewed commit from its lockfile. Stopping the server removes demo sessions.
