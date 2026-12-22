// One request, one signature. The same file runs in the portal and in the
// agent's command line tool, so both sides always build identical text.
export type Terms = {
  id: string; // delegation ID chosen by the institution's page
  owner: string; // member ID of the person the agent acts for
  agentId: string; // registration ID of the agent
  orgId: string;
  orgName: string;
  action: string;
};

const PREFIX = "yma1.";
const CURVE = { name: "ECDSA", namedCurve: "P-256" };
const SIGNATURE = { name: "ECDSA", hash: "SHA-256" };

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
function decode(text: string) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw Error("Not base64url");
  const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
const utf8 = (text: string) => new TextEncoder().encode(text);

/** The exact text an agent signs. It is safe to paste into any shell. */
export function challenge(t: Terms) {
  const parts = [t.id, t.owner, t.agentId, t.orgId, t.orgName, t.action];
  return PREFIX + encode(utf8(JSON.stringify(parts)));
}

/** Read a challenge back. Anything this module would not write is refused. */
export function readChallenge(text: string): Terms {
  let parts: unknown;
  try {
    if (!text.startsWith(PREFIX)) throw Error();
    parts = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        decode(text.slice(PREFIX.length)),
      ),
    );
  } catch {
    throw Error("This is not a YesMyAgent challenge.");
  }
  if (
    !Array.isArray(parts) ||
    parts.length !== 6 ||
    !parts.every((p) => typeof p === "string" && p.length > 0)
  )
    throw Error("This is not a YesMyAgent challenge.");
  const [id, owner, agentId, orgId, orgName, action] = parts as string[];
  const terms = { id, owner, agentId, orgId, orgName, action };
  if (challenge(terms) !== text)
    throw Error("This is not a YesMyAgent challenge.");
  return terms;
}

/** A new key pair. `key` is public. `secret` must stay with the agent. */
export async function createKey() {
  const pair = await crypto.subtle.generateKey(CURVE, true, ["sign", "verify"]);
  return {
    key: encode(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
    ),
    secret: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
}

export async function sign(secret: JsonWebKey, terms: Terms) {
  const key = await crypto.subtle.importKey("jwk", secret, CURVE, false, [
    "sign",
  ]);
  return encode(
    new Uint8Array(
      await crypto.subtle.sign(SIGNATURE, key, utf8(challenge(terms))),
    ),
  );
}

/** True only if the holder of this key signed exactly these terms. */
export async function verify(key: string, terms: Terms, proof: string) {
  try {
    const signer = await crypto.subtle.importKey(
      "raw",
      decode(key),
      CURVE,
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      SIGNATURE,
      signer,
      decode(proof),
      utf8(challenge(terms)),
    );
  } catch {
    return false;
  }
}

/** The one code an owner hands to an agent: member ID and registration ID. */
export function readLink(code: string) {
  const match = /^([A-Za-z0-9_-]{20,80})\.([A-Za-z0-9]{20})$/.exec(code.trim());
  return match && { owner: match[1], agentId: match[2] };
}
