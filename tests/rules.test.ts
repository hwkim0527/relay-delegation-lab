import test from "node:test";
import assert from "node:assert/strict";
import {
  fresh,
  run,
  proof,
  verify,
  refresh,
  type Kind,
  type State,
} from "../packages/verifier/engine.ts";

const now = Date.UTC(2026, 11, 21, 7, 30);
function issue(kind: Kind = "show", count = 1, consent = true, s = fresh()) {
  const out = run(
    s,
    ["phone", "qr"].includes(kind) ? "codes" : "requests",
    { kind },
    now,
  );
  const m = s.grants[0];
  const answer = run(
    s,
    "requests/" + out.id + "/decision",
    { allow: true, count, consent },
    now,
  );
  return { s, m, answer, request: proof(m, "operation-1") };
}
test("01 · showtime is read once, minimal receipt", () => {
  const { s, m, request } = issue();
  const r = verify(s, request, now);
  assert("result" in r && r.receipt);
  assert.equal(r.result, "19:30");
  assert.equal(m.left, 0);
  assert.deepEqual(Object.keys(r.receipt!).sort(), [
    "action",
    "at",
    "id",
    "status",
  ]);
  assert.equal(
    verify(s, { ...request, op: "another-1" }, now).status,
    "blocked",
  );
});
test("02 · business has its own daily limit and cannot bundle", () => {
  assert.equal(issue("bank", 5).answer.status, "blocked");
  const { s, request } = issue("bank");
  s.cap = 1;
  const check = verify(s, request, now);
  assert("result" in check && check.result === "received");
  assert.equal(run(s, "requests", { kind: "bank" }, now).status, "escalated");
});
test("03 · the sixth check cannot spend a five-use grant", () => {
  const { s, m } = issue("show", 5);
  for (let i = 1; i <= 6; i++)
    assert.equal(
      verify(s, proof(m, "operation-" + i), now).status,
      i <= 5 ? "verified" : "blocked",
    );
  assert.equal(s.receipts.length, 5);
});
test("04 · phone and QR need a matching pass, owner decision and live expiry", () => {
  for (const kind of ["phone", "qr"] as const) {
    let { s, m, request } = issue(kind);
    const b = { ...request, code: m.code, customer: "1234" };
    assert.equal(
      run(
        s,
        "verifications",
        {
          ...b,
          ...(kind === "phone" ? { customer: "5678" } : { code: "invalid" }),
        },
        now,
      ).status,
      "blocked",
    );
    assert.equal(run(s, "verifications", b, now).status, "waiting");
    assert.equal(m.code, undefined);
    assert.equal(s.receipts.length, 0);
    run(s, "requests/" + m.id + "/decision", { allow: false }, now);
    assert.equal(run(s, "verifications", b, now).status, "blocked");
    const next = issue(kind);
    assert.equal(
      run(
        next.s,
        "verifications",
        { ...next.request, code: next.m.code, customer: "1234" },
        next.m.until,
      ).status,
      "blocked",
    );
  }
});
test("04b · only the desk that presented the pass can finish the check", () => {
  for (const kind of ["phone", "qr"] as const) {
    const { s, m, request } = issue(kind);
    const desk = { ...request, code: m.code, customer: "1234" };
    // A malformed operation ID must not burn the pass.
    assert.equal(
      run(s, "verifications", { ...desk, op: "bad" }, now).status,
      "blocked",
    );
    assert.equal(run(s, "verifications", desk, now).status, "waiting");
    run(
      s,
      "requests/" + m.id + "/decision",
      { allow: true, consent: true },
      now,
    );
    const other = { ...request, op: "other-desk-1" };
    for (const attempt of [
      other,
      { ...other, customer: "8888" },
      { ...other, code: desk.code, customer: "1234" },
      ...(kind === "phone" ? [{ ...desk, customer: "8888" }] : []),
    ])
      assert.equal(run(s, "verifications", attempt, now).status, "blocked");
    assert.equal(verify(s, proof(m, "other-desk-2"), now).status, "blocked");
    assert.equal(m.left, 1);
    assert.equal(s.receipts.length, 0);
    assert.equal(run(s, "verifications", desk, now).status, "verified");
    assert.equal(run(s, "verifications", desk, now).status, "replayed");
    assert.equal(s.receipts.length, 1);
  }
});
test("05 · reject unsupported or extra instructions before review", () => {
  const s = fresh();
  for (const payload of [
    { kind: "transfer" },
    { kind: "show", action: "purchase" },
    { kind: "show", org: "different" },
  ])
    assert.equal(run(s, "requests", payload, now).status, "blocked");
  assert.equal(s.grants.length, 0);
  assert.equal(s.log[0].type, "invalid");
});
test("06 · agent, account, institution, scope, version are bound", () => {
  const { s, m, request } = issue();
  for (const key of ["agent", "org", "account", "subject", "action", "id"])
    assert.equal(
      verify(s, { ...request, [key]: "other" }, now).status,
      "blocked",
    );
  m.version = 2;
  assert.equal(verify(s, request, now).status, "blocked");
  assert.equal(m.left, 1);
});
test("07 · approval without sharing, withdrawal and timeout", () => {
  const { s, m, request } = issue("show", 5, false);
  assert.equal(verify(s, request, now).status, "waiting");
  run(s, "requests/" + m.id + "/decision", { allow: true, consent: true }, now);
  assert.equal(verify(s, request, now).status, "verified");
  run(s, "mandates/" + m.id + "/withdraw", {}, now);
  assert.equal(verify(s, proof(m, "operation-2"), now).status, "waiting");
  refresh(s, now + 300000);
  assert.equal(m.status, "expired");
  assert.equal(m.left, 4);
});
test("08 · exact deadline is exclusive", () => {
  const { s, m, request } = issue("bank");
  assert.equal(verify(s, request, m.until).status, "blocked");
});
test("10 · replay returns a receipt, never another use or a fresh result", () => {
  const { s, m, request } = issue("show", 5);
  const r = verify(s, request, now);
  assert("result" in r && r.receipt);
  assert.deepEqual(verify(s, request, now), {
    status: "replayed",
    receipt: r.receipt,
  });
  assert.equal(m.left, 4);
  assert.equal(verify(s, { ...request, org: "other" }, now).status, "blocked");
});
test("11 · stop all, employee departure, replacing an agent", () => {
  for (const kind of ["show", "bank"] as const) {
    const { s, m, request } = issue(kind, 1, false);
    verify(s, request, now);
    if (kind === "bank") run(s, "company", { enabled: false, cap: 2 }, now);
    else run(s, "agents/link", { step: 3, agent: "assistant-b" }, now);
    assert.equal(m.status, "revoked");
    assert.equal(verify(s, request, now).status, "blocked");
  }
  const { s, request } = issue();
  run(s, "mandates/revoke-all", {}, now);
  assert.equal(verify(s, request, now).status, "blocked");
});
test("12 · unmatched institution receipt freezes issuance", () => {
  const { s, request } = issue();
  verify(s, request, now);
  delete s.used[request.op];
  assert.equal(run(s, "requests", { kind: "bank" }, now).status, "mismatch");
});
test("12b · either ledger missing, duplicate or altered freezes once", () => {
  const corruptions: Array<(s: State) => void> = [
    (s) => s.receipts.pop(),
    (s) => s.receipts.push({ ...s.receipts[0] }),
    (s) => {
      s.receipts[1] = { ...s.receipts[0] };
    },
    (s) => {
      s.receipts[0].at++;
    },
    (s) => {
      s.used["operation-1"].receipt.id = "different";
    },
  ];
  for (const corrupt of corruptions) {
    const { s, m, request } = issue("show", 5);
    assert.equal(verify(s, request, now).status, "verified");
    assert.equal(verify(s, proof(m, "operation-2"), now).status, "verified");
    corrupt(s);
    assert.equal(run(s, "requests", { kind: "bank" }, now).status, "mismatch");
    assert.equal(m.status, "revoked");
    assert.equal(verify(s, request, now).status, "blocked");
    assert.equal(s.log.filter((e) => e.type === "mismatch").length, 1);
  }
});
test("12c · reordering valid receipts preserves replay", () => {
  const { s, m, request } = issue("show", 5);
  verify(s, request, now);
  verify(s, proof(m, "operation-2"), now);
  s.receipts.reverse();
  assert.equal(verify(s, request, now).status, "replayed");
  assert.equal(s.frozen, false);
  assert.equal(m.left, 3);
});
test("Consent stops at five minutes or the original QR expiry, whichever comes first", () => {
  for (const kind of ["show", "qr"] as const) {
    const { s, m, request } = issue(kind, 1, false);
    const start = now + 1000;
    const end = kind === "qr" ? now + 120000 : start + 300000;
    assert.equal(
      run(s, "verifications", { ...request, code: m.code }, start).status,
      "waiting",
    );
    assert.equal(m.waitUntil, end);
    assert.equal(verify(s, request, end - 1).status, "waiting");
    assert.equal(m.waitUntil, end);
    assert.equal(
      run(
        s,
        "requests/" + m.id + "/decision",
        { allow: true, consent: true },
        end,
      ).status,
      "blocked",
    );
    assert.equal(m.status, "expired");
    assert.equal(s.receipts.length, 0);
  }
});
test("Repeated declines pause only this agent", () => {
  const s: State = fresh();
  for (let i = 0; i < 3; i++) {
    const r = run(s, "requests", { kind: "show" }, now);
    run(s, "requests/" + r.id + "/decision", { allow: false }, now);
  }
  assert.equal(run(s, "requests", { kind: "show" }, now).status, "cooldown");
  assert.equal(run(s, "requests", { kind: "bank" }, now).status, "review");
});
