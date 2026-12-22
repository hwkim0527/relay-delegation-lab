// Start the local server with npm start before running this client.
import assert from "node:assert/strict";

const port = Number(process.env.PORT || 4176);
const base = `http://127.0.0.1:${port}`;
const start = await fetch(base, { redirect: "error" });
const cookie = start.headers.get("set-cookie")?.split(";")[0];
assert(start.ok && cookie?.startsWith("relay="), "Start YesMyAgent with npm start");

async function call(path, data) {
  const response = await fetch(`${base}/v1/${path}`, {
    method: data ? "POST" : "GET",
    headers: { cookie, "content-type": "application/json" },
    body: data && JSON.stringify(data),
    redirect: "error",
  });
  assert(response.ok, `HTTP ${response.status} at ${path}`);
  return response.json();
}

const { id, templates } = await call("requests", { kind: "bank" });
const decision = await call(`requests/${id}/decision`, {
  allow: true,
  consent: true,
  count: 1,
});
assert.equal(decision.status, "active");
const { org, account, subject, action, agent } = templates.bank;
const payload = { id, org, account, subject, action, agent, op: "bank-demo-001" };

const first = await call("verifications", payload);
assert.equal(first.status, "verified");
assert.equal(first.result, "received");
console.log("Bank check →", first.result);

const retry = await call("verifications", payload);
assert.equal(retry.status, "replayed");
assert.deepEqual(retry.receipt, first.receipt);
assert(!("result" in retry));
console.log("Retry →", retry.status);

const receipt = await call(`verifications/${payload.op}`);
assert.deepEqual(receipt, first.receipt);
console.log("Receipt →", receipt.action, receipt.status);
