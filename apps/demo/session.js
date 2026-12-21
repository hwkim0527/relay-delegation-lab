import QRCode from "qrcode";
import { fresh, run, templates } from "../../packages/verifier/engine.ts";

let session = fresh();

window.relayDemo = async function request(path, data = {}) {
  if (path === "reset") {
    session = fresh();
    path = "state";
  }
  const result = run(session, path, data);
  if (path === "verifications") return structuredClone(result);

  // Give the UI the same snapshot it would receive from the local HTTP server.
  const { used, denied, ...state } = session;
  const qr = state.grants.find((m) => m.kind === "qr" && m.code);
  const image = qr
    ? await QRCode.toDataURL(qr.code, { width: 260, margin: 4 })
    : null;
  return structuredClone({ ...result, state, templates, image });
};
