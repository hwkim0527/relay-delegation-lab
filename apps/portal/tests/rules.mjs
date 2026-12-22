import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import {
  doc,
  collection,
  setDoc,
  getDoc,
  getDocs,
  query,
  where,
  limit,
  updateDoc,
  deleteDoc,
  runTransaction,
  setLogLevel,
  writeBatch,
  serverTimestamp as ts,
  Timestamp,
} from "firebase/firestore";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test, before, after, beforeEach } from "node:test";

if (!process.env.FIRESTORE_EMULATOR_HOST?.startsWith("127.0.0.1:"))
  throw Error("Use the loopback emulator");
setLogLevel("silent");

const u = (k) => k.repeat(24);
const email = (k) => k + "@example.invalid";
const KEY = "B" + "k".repeat(86);
const PROOF = "p".repeat(86);
const AGENT = "A".repeat(20);
const FOREIGN = "F".repeat(20);
const ORG = "institutions/" + u("b");
let env, boss, org, me, other, unverified;

const user = (k, verified = true) =>
  env
    .authenticatedContext(u(k), {
      email: email(k),
      email_verified: verified,
      firebase: { sign_in_provider: "password" },
    })
    .firestore();
const seed = (path, d) =>
  env.withSecurityRulesDisabled((c) =>
    setDoc(doc(c.firestore(), path), d, { merge: true }),
  );
const peek = async (path) => {
  let data;
  await env.withSecurityRulesDisabled(async (c) => {
    data = (await getDoc(doc(c.firestore(), path))).data();
  });
  return data;
};
const application = () => ({
  name: "Test Institute",
  email: email("b"),
  kind: "bank",
  state: "pending",
  created: ts(),
});
const registration = (k) => ({
  owner: u(k),
  name: "Agent one",
  key: KEY,
  state: "active",
  created: ts(),
});
const request = (more = {}) => ({
  orgId: u("b"),
  orgName: "Test Institute",
  owner: u("c"),
  agentId: AGENT,
  action: "filing",
  proof: PROOF,
  state: "requested",
  created: ts(),
  ...more,
});
const freshId = () => doc(collection(org, "grants")).id;
const step = (db, id, state, more = {}) =>
  updateDoc(doc(db, "grants", id), { state, updated: ts(), ...more });
const share = (db, id, more = {}) =>
  step(db, id, "shared", { agentName: "Agent one", agentKey: KEY, ...more });
async function open(state = "requested") {
  const id = freshId();
  await setDoc(doc(org, "grants", id), request());
  if (state === "approved") await step(me, id, "approved");
  if (state === "shared") await share(me, id);
  return id;
}
const receipt = (id, more = {}) => ({
  grant: id,
  orgId: u("b"),
  orgName: "Test Institute",
  owner: u("c"),
  agentId: AGENT,
  agentName: "Agent one",
  agentKey: KEY,
  action: "filing",
  proof: PROOF,
  at: ts(),
  ...more,
});
function consume(id, more) {
  const batch = writeBatch(org);
  batch.update(doc(org, "grants", id), { state: "used", updated: ts() });
  batch.set(doc(org, "receipts", id), receipt(id, more));
  return batch.commit();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-yma-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
  boss = user("a");
  org = user("b");
  me = user("c");
  other = user("d");
  unverified = user("e", false);
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed("control/owner", { uid: u("a") });
  await seed(ORG, { ...application(), state: "active" });
  await seed("agents/" + AGENT, registration("c"));
  await seed("agents/" + FOREIGN, registration("d"));
});

test("institution · applies, waits for the operator, never approves itself", async () => {
  await env.clearFirestore();
  await seed("control/owner", { uid: u("a") });
  await assertFails(getDoc(doc(other, "control/owner")));
  await assertFails(setDoc(doc(other, "control/owner"), { uid: u("d") }));
  await assertFails(
    setDoc(doc(unverified, "institutions", u("e")), {
      ...application(),
      email: email("e"),
    }),
  );
  await assertFails(
    setDoc(doc(org, ORG), { ...application(), state: "active" }),
  );
  await assertFails(
    setDoc(doc(org, ORG), { ...application(), email: email("d") }),
  );
  await assertSucceeds(setDoc(doc(org, ORG), application()));
  await assertFails(
    updateDoc(doc(org, ORG), { state: "active", reviewed: ts() }),
  );
  await seed("agents/" + AGENT, registration("c"));
  await assertFails(setDoc(doc(org, "grants", freshId()), request()));
  await assertSucceeds(
    updateDoc(doc(boss, ORG), { state: "active", reviewed: ts() }),
  );
  await assertSucceeds(setDoc(doc(org, "grants", freshId()), request()));
});

test("institution · only a declined applicant can apply again, back to pending", async () => {
  for (const state of ["pending", "active", "suspended"]) {
    await seed(ORG, { state });
    await assertFails(setDoc(doc(org, ORG), application()));
  }
  await seed(ORG, { state: "denied" });
  await assertFails(
    setDoc(doc(org, ORG), { ...application(), state: "active" }),
  );
  await assertFails(setDoc(doc(other, ORG), application()));
  await assertSucceeds(
    setDoc(doc(org, ORG), { ...application(), name: "Corrected name" }),
  );
  assert.equal((await peek(ORG)).state, "pending");
});

test("agent · only its owner registers, reads and stops it", async () => {
  const mine = doc(me, "agents", "N".repeat(20));
  await assertFails(setDoc(mine, registration("d")));
  await assertFails(setDoc(mine, { ...registration("c"), key: "short" }));
  await assertFails(setDoc(mine, { ...registration("c"), note: "extra" }));
  await assertFails(
    setDoc(doc(unverified, "agents", "U".repeat(20)), registration("e")),
  );
  await assertSucceeds(setDoc(mine, registration("c")));
  await assertSucceeds(
    getDocs(
      query(collection(me, "agents"), where("owner", "==", u("c")), limit(50)),
    ),
  );
  await assertFails(getDocs(query(collection(me, "agents"), limit(50))));
  const path = "agents/" + AGENT;
  for (const db of [org, other, boss]) await assertFails(getDoc(doc(db, path)));
  await assertFails(updateDoc(doc(me, path), { key: "B" + "z".repeat(86) }));
  await assertFails(
    updateDoc(doc(other, path), { state: "stopped", updated: ts() }),
  );
  await assertSucceeds(
    updateDoc(doc(me, path), { state: "stopped", updated: ts() }),
  );
  await assertFails(
    updateDoc(doc(me, path), { state: "active", updated: ts() }),
  );
  await assertFails(deleteDoc(doc(me, path)));
});

test("request · names a registered, active agent of that same owner", async () => {
  const attempt = (more) =>
    setDoc(doc(org, "grants", freshId()), request(more));
  await assertFails(attempt({ agentId: "Z".repeat(20) }));
  await assertFails(attempt({ agentId: FOREIGN }));
  await assertFails(attempt({ proof: "" }));
  await assertFails(attempt({ action: "transfer" }));
  await assertFails(attempt({ orgName: "Another name" }));
  await assertFails(attempt({ agentKey: KEY }));
  const { proof, ...unsigned } = request();
  await assertFails(setDoc(doc(org, "grants", freshId()), unsigned));
  await assertSucceeds(attempt({}));
  await seed("agents/" + AGENT, { state: "stopped" });
  await assertFails(attempt({}));
});

test("privacy · the institution sees no agent name or key before consent", async () => {
  const id = await open("approved");
  const seen = (await getDoc(doc(org, "grants", id))).data();
  assert.ok(!("agentKey" in seen) && !("agentName" in seen));
  await assertFails(
    step(me, id, "approved", { agentName: "Agent one", agentKey: KEY }),
  );
  await assertFails(getDoc(doc(other, "grants", id)));
  await assertFails(getDocs(query(collection(me, "grants"), limit(10))));
  await assertSucceeds(
    getDocs(
      query(collection(me, "grants"), where("owner", "==", u("c")), limit(100)),
    ),
  );
  await assertSucceeds(share(me, id));
  assert.equal(
    (await getDoc(doc(org, "grants", id))).data().agentKey,
    KEY,
    "shared with consent",
  );
});

test("decision · belongs to the owner and copies the registered key", async () => {
  const id = await open();
  await assertFails(step(org, id, "approved"));
  await assertFails(share(org, id));
  await assertFails(step(other, id, "approved"));
  await assertFails(step(me, id, "approved", { action: "booking" }));
  await assertFails(step(me, id, "used"));
  await assertFails(step(me, id, "shared"));
  await assertFails(share(me, id, { agentKey: "B" + "z".repeat(86) }));
  await assertFails(share(me, id, { agentName: "Impostor" }));
  await assertFails(share(me, id, { proof: "q".repeat(86) }));
  await assertSucceeds(share(me, id));
  await assertFails(share(me, id));
});

test("use · consent first, exact receipt, once even in a race", async () => {
  const id = await open("approved");
  await assertFails(consume(id));
  await assertSucceeds(share(me, id));
  await assertFails(step(org, id, "used"));
  for (const more of [
    { action: "booking" },
    { proof: "q".repeat(86) },
    { agentKey: "B" + "z".repeat(86) },
    { orgName: "Another name" },
    { note: "extra" },
  ])
    await assertFails(consume(id, more));
  const once = () =>
    runTransaction(org, async (tx) => {
      const ref = doc(org, "grants", id);
      if ((await tx.get(ref)).data().state !== "shared") throw Error("spent");
      tx.update(ref, { state: "used", updated: ts() });
      tx.set(doc(org, "receipts", id), receipt(id));
    });
  const results = await Promise.allSettled([once(), once(), consume(id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await assertSucceeds(getDoc(doc(me, "receipts", id)));
  await assertSucceeds(getDoc(doc(org, "receipts", id)));
  await assertFails(getDoc(doc(other, "receipts", id)));
  await assertFails(updateDoc(doc(org, "receipts", id), { at: ts() }));
  await assertFails(deleteDoc(doc(org, "receipts", id)));
  await assertFails(consume(id));
  await assertFails(step(me, id, "revoked"));
});

test("stop · a stopped agent, revocation or suspension blocks open grants", async () => {
  const [waiting, approved, stopped, revoked, suspended] = await Promise.all([
    open(),
    open("approved"),
    open("shared"),
    open("shared"),
    open("shared"),
  ]);
  await assertSucceeds(step(me, revoked, "revoked"));
  await assertFails(consume(revoked));
  await assertFails(step(me, revoked, "approved"));
  await assertSucceeds(
    updateDoc(doc(boss, ORG), { state: "suspended", reviewed: ts() }),
  );
  await assertFails(consume(suspended));
  await assertFails(share(me, waiting));
  await assertSucceeds(
    updateDoc(doc(boss, ORG), { state: "active", reviewed: ts() }),
  );
  await assertSucceeds(
    updateDoc(doc(me, "agents", AGENT), { state: "stopped", updated: ts() }),
  );
  await assertFails(consume(stopped));
  await assertFails(share(me, approved));
  await assertFails(step(me, waiting, "approved"));
  await assertSucceeds(step(me, waiting, "revoked"));
});

test("deadline · thirty minutes to decide, five to consent, five to use", async () => {
  const ago = (ms) => Timestamp.fromMillis(Date.now() - ms);
  const late = await open();
  await seed("grants/" + late, { created: ago(1801000) });
  await assertFails(step(me, late, "approved"));
  await assertFails(share(me, late));
  await assertSucceeds(step(me, late, "revoked"));
  const consent = await open("approved");
  await seed("grants/" + consent, { updated: ago(301000) });
  await assertFails(share(me, consent));
  const use = await open("shared");
  await seed("grants/" + use, { updated: ago(301000) });
  await assertFails(consume(use));
  await seed("grants/" + use, { updated: ago(270000) });
  await assertSucceeds(consume(use));
});
