import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import QRCode from "qrcode";
import {
  fresh,
  run,
  templates,
  type State,
} from "../../packages/verifier/engine.ts";

const db = new DatabaseSync(":memory:");
db.exec(
  "CREATE TABLE sessions (sid TEXT PRIMARY KEY, state TEXT NOT NULL, touched INTEGER NOT NULL)",
);
const port = Number(process.env.PORT || 4176);
const host = "127.0.0.1:" + port;
const assets = new Map([
  ["/", ["text/html", "../web/index.html"]],
  ["/app.js", ["text/javascript", "../web/app.js"]],
  ["/ui.css", ["text/css", "../web/ui.css"]],
  ["/ticket.svg", ["image/svg+xml", "../web/ticket.svg"]],
  ["/jsQR.js", ["text/javascript", "../../node_modules/jsqr/dist/jsQR.js"]],
]);
const routes =
  /^(agents\/link|company|requests|codes|requests\/[a-f0-9-]+\/decision|institutions\/[a-f0-9-]+\/link|verifications|mandates\/[a-f0-9-]+\/(revoke|withdraw)|mandates\/revoke-all|reset)$/;
const get = (sid: string): State | undefined => {
  const row = db.prepare("SELECT state FROM sessions WHERE sid=?").get(sid);
  if (row) return JSON.parse(String(row.state));
};
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  function json(status: number, body: unknown) {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify(body));
  }
  if (
    req.headers.host !== host ||
    (req.headers.origin && req.headers.origin !== "http://" + host)
  )
    return json(403, { status: "blocked" });
  const url = req.url || "";
  const asset = assets.get(url);
  let sid =
    req.headers.cookie?.match(/(?:^|; )relay=([0-9a-f-]{36})(?:;|$)/)?.[1] ||
    "";
  try {
    if (asset && req.method === "GET") {
      if (url === "/" && !get(sid)) {
        sid = randomUUID();
        db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
          sid,
          JSON.stringify(fresh()),
          Date.now(),
        );
        res.setHeader(
          "Set-Cookie",
          "relay=" + sid + "; Path=/; HttpOnly; SameSite=Strict",
        );
      }
      const data = readFileSync(new URL(asset[1], import.meta.url));
      res.writeHead(200, { "Content-Type": asset[0] + "; charset=utf-8" });
      return res.end(data);
    }
    if (!url.startsWith("/v1/")) return json(404, { status: "missing" });
    const path = url.slice(4);
    let body: Record<string, unknown> = {};
    if (
      req.method === "POST" &&
      routes.test(path) &&
      req.headers["content-type"] === "application/json"
    ) {
      let raw = "";
      for await (const part of req) {
        raw += part;
        if (raw.length > 4096) return json(413, { status: "blocked" });
      }
      body = JSON.parse(raw);
      if (!body || typeof body !== "object" || Array.isArray(body))
        return json(400, { status: "blocked" });
    } else if (
      req.method !== "GET" ||
      !(
        path === "state" ||
        path === "audit-events" ||
        /^verifications\/[a-zA-Z0-9-]+$/.test(path)
      )
    ) {
      return json(404, { status: "blocked" });
    }
    db.exec("BEGIN IMMEDIATE");
    const current = get(sid);
    if (!current) {
      db.exec("ROLLBACK");
      return json(401, { status: "expired" });
    }
    const s = path === "reset" ? fresh() : current;
    const result = run(
      s,
      path === "reset" || req.method === "GET" ? "state" : path,
      body,
    );
    db.prepare("UPDATE sessions SET state=?, touched=? WHERE sid=?").run(
      JSON.stringify(s),
      Date.now(),
      sid,
    );
    db.exec("COMMIT");
    if (path === "audit-events") return json(200, s.log);
    if (path.startsWith("verifications/")) {
      if (s.frozen) return json(409, { status: "mismatch" });
      const receipt = s.used[path.slice(14)]?.receipt;
      return receipt ? json(200, receipt) : json(404, { status: "blocked" });
    }
    if (path === "verifications") return json(200, result);
    const qr = s.grants.find((m) => m.kind === "qr" && m.code);
    const image = qr
      ? await QRCode.toDataURL(qr.code!, { width: 260, margin: 4 })
      : null;
    const { used, denied, ...view } = s;
    return json(200, { ...result, state: view, templates, image });
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    if (!(e instanceof SyntaxError)) console.error(e);
    return json(e instanceof SyntaxError ? 400 : 500, { status: "blocked" });
  }
});
setInterval(
  () =>
    db
      .prepare("DELETE FROM sessions WHERE touched < ?")
      .run(Date.now() - 86400000),
  60000,
).unref();
server.listen(port, "127.0.0.1", () =>
  console.log("YesMyAgent · http://" + host + "/"),
);
