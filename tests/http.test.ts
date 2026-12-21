import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import assert from "node:assert/strict";

test("09 · 100 concurrent HTTP checks spend one grant once", async (t) => {
  const port = String(24000 + (process.pid % 12000));
  const child = spawn(process.execPath, ["apps/server/main.ts"], {
    env: { ...process.env, PORT: port },
  });
  t.after(() => child.kill());
  await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Server did not start");
    }),
  ]);
  const root = "http://127.0.0.1:" + port;
  const cookie = (await fetch(root)).headers.get("set-cookie")!.split(";")[0];
  const post = async (path: string, data: object) =>
    (await (
      await fetch(root + "/v1/" + path, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(data),
      })
    ).json()) as any;
  const { id, templates } = await post("requests", { kind: "show" });
  await post("requests/" + id + "/decision", {
    allow: true,
    consent: true,
    count: 1,
  });
  const results = await Promise.all(
    Array.from({ length: 100 }, (_, i) =>
      post("verifications", { ...templates.show, id, op: "receipt-" + i }),
    ),
  );
  assert.equal(results.filter((r) => r.status === "verified").length, 1);
  assert.equal(results.filter((r) => r.status === "blocked").length, 99);
  const r = results.find((v) => v.receipt);
  assert.equal(
    (
      await fetch(root + "/v1/verifications/" + r.receipt.id, {
        headers: { cookie },
      })
    ).status,
    200,
  );
  assert.equal((await fetch(root + "/v1/state")).status, 401);
});
