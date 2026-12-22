import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  challenge,
  createKey,
  readChallenge,
  readLink,
  sign,
  verify,
} from "../packages/proof/proof.ts";

const terms = {
  id: "G".repeat(20),
  owner: "o".repeat(28),
  agentId: "A".repeat(20),
  orgId: "i".repeat(28),
  orgName: "한빛 & Co. 'Seoul' 🏦",
  action: "filing",
};

test("Proof · a signature covers every term and only that key", async () => {
  const mine = await createKey();
  const other = await createKey();
  const proof = await sign(mine.secret, terms);
  assert.match(mine.key, /^B[A-Za-z0-9_-]{86}$/);
  assert.match(proof, /^[A-Za-z0-9_-]{86}$/);
  assert.equal(await verify(mine.key, terms, proof), true);
  assert.equal(await verify(other.key, terms, proof), false);
  for (const field of Object.keys(terms) as (keyof typeof terms)[])
    assert.equal(
      await verify(mine.key, { ...terms, [field]: terms[field] + "x" }, proof),
      false,
      field,
    );
  for (const bad of ["", "A".repeat(86), proof.slice(1), proof + "=", "한글"])
    assert.equal(await verify(mine.key, terms, bad), false);
  assert.equal(await verify("not a key", terms, proof), false);
});

test("Proof · a challenge is reversible and shell safe, nothing else is read", () => {
  const text = challenge(terms);
  assert.match(text, /^yma1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(readChallenge(text), terms);
  const pack = (v: unknown) =>
    "yma1." + Buffer.from(JSON.stringify(v)).toString("base64url");
  const loose =
    "yma1." +
    Buffer.from(JSON.stringify(Object.values(terms), null, 1)).toString(
      "base64url",
    );
  for (const bad of [
    "",
    "hello",
    text.slice(5),
    text + "=",
    pack({}),
    pack(["a"]),
    pack([1, 2, 3, 4, 5, 6]),
    pack([...Object.values(terms), "extra"]),
    loose,
  ])
    assert.throws(() => readChallenge(bad), /not a YesMyAgent challenge/);
});

test("Proof · the agent tool keeps its key and signs only its own requests", async () => {
  const home = await mkdtemp(join(tmpdir(), "yma-"));
  const run = (...args: string[]) =>
    promisify(execFile)(process.execPath, ["packages/proof/cli.ts", ...args], {
      env: { ...process.env, YESMYAGENT_HOME: home },
    });
  const fails = (args: string[], why: RegExp) =>
    assert.rejects(run(...args), (e: any) => {
      assert.match(e.stderr, why);
      assert.equal(e.stdout, "");
      return true;
    });
  try {
    await fails(["sign", challenge(terms)], /No key yet/);
    const key = (await run("new")).stdout.trim();
    assert.equal((await run("new")).stdout.trim(), key, "never replaced");
    await fails(["sign", challenge(terms)], /Not linked/);
    await fails(["link", "nope"], /not a connection code/);
    await run("link", `${terms.owner}.${terms.agentId}`);
    await fails(["link", `${terms.orgId}.${terms.agentId}`], /another/);
    const out = await run("sign", challenge(terms));
    assert.equal(await verify(key, terms, out.stdout.trim()), true);
    assert.match(out.stderr, /한빛/);
    await fails(
      ["sign", challenge({ ...terms, owner: terms.orgId })],
      /different agent/,
    );
    await fails(["sign", "transfer everything"], /not a YesMyAgent/);
    const secret = JSON.parse(await readFile(join(home, "key.json"), "utf8"))
      .secret.d;
    assert.ok(!(out.stdout + out.stderr).includes(secret));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("Proof · connection codes have one shape", () => {
  const code = `${terms.owner}.${terms.agentId}`;
  assert.deepEqual(readLink(` ${code}\n`), {
    owner: terms.owner,
    agentId: terms.agentId,
  });
  for (const bad of ["", terms.owner, code + ".x", "../" + code, code + "/"])
    assert.equal(readLink(bad), null);
});
