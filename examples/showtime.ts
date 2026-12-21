// No server, account, or API key needed. Run with Node.js 24.
import assert from "node:assert/strict";
import { fresh, proof, run, verify } from "../packages/verifier/engine.ts";

const session = fresh();
const now = Date.now();
const request = run(session, "requests", { kind: "show" }, now);
const decide = `requests/${request.id}/decision`;
run(session, decide, { allow: true, consent: false, count: 1 }, now);

// "proof" fills in simulated actor and task fields. It is not a signature.
const grant = session.grants[0];
const check = proof(grant, "theater-0001");
const pending = verify(session, check, now);
assert.equal(pending.status, "waiting");
assert.equal(grant.left, 1);
console.log("1. Share later    → waiting   · 1 use left");

run(session, decide, { allow: true, consent: true }, now + 1000);
const wrong = verify(session, { ...check, action: "show.cancel" }, now + 1001);
assert.equal(wrong.status, "blocked");
assert.equal(grant.left, 1);
console.log("2. Cancel booking → blocked   · 1 use left");

const allowed = verify(session, check, now + 1002);
assert.equal(allowed.status, "verified");
assert("result" in allowed && allowed.result === "19:30");
assert.equal(grant.left, 0);
console.log("3. Read showtime  → verified  · 19:30");

const retry = verify(session, check, now + 1003);
assert.equal(retry.status, "replayed");
assert("receipt" in retry && retry.receipt?.id === check.op);
assert(!("result" in retry));
assert.equal(session.receipts.length, 1);
console.log("4. Retry same ID  → replayed  · original receipt only");

const again = verify(session, proof(grant, "theater-0002"), now + 1004);
assert.equal(again.status, "blocked");
console.log("5. New request    → blocked   · 0 uses left");
