// The agent's side of YesMyAgent. Keeps a private key on this computer and
// signs only requests addressed to the linked registration.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createKey, readChallenge, readLink, sign } from "./proof.ts";

const folder = process.env.YESMYAGENT_HOME || join(homedir(), ".yesmyagent");
const path = join(folder, "key.json");
type Saved = { key: string; secret: JsonWebKey; link?: string };

const usage = `YesMyAgent agent key

  new               Create a key once and print the public key
  link <code>       Remember the connection code your owner gives you
  sign <challenge>  Sign one institution request and print the proof

The private key stays in ${path}
Set YESMYAGENT_HOME to keep a separate key for another agent.`;

async function saved(): Promise<Saved | null> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw Error(`Cannot read ${path}. Nothing was changed.`);
  }
}
async function need() {
  const state = await saved();
  if (!state) throw Error("No key yet. Run the new command first.");
  return state;
}

async function main([command, value, ...rest]: string[]) {
  if (rest.length) throw Error("Too many values. Paste the code as one word.");
  if (command === "new" && !value) {
    const old = await saved();
    if (old) {
      console.error("A key already exists. Showing its public key.");
      return console.log(old.key);
    }
    const state = await createKey();
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(path, JSON.stringify(state), { mode: 0o600, flag: "wx" });
    console.error("Public key. Your owner registers this in the portal:");
    return console.log(state.key);
  }
  if (command === "link" && value) {
    const state = await need();
    const code = value.trim();
    if (!readLink(code)) throw Error("This is not a connection code.");
    if (state.link && state.link !== code)
      throw Error(
        "This key is linked to another registration. Use a new YESMYAGENT_HOME for a different owner.",
      );
    await writeFile(path, JSON.stringify({ ...state, link: code }), {
      mode: 0o600,
    });
    return console.log("Linked.");
  }
  if (command === "sign" && value) {
    const state = await need();
    const terms = readChallenge(value.trim());
    if (!state.link) throw Error("Not linked. Run the link command first.");
    if (state.link !== `${terms.owner}.${terms.agentId}`)
      throw Error("This request names a different agent. Nothing was signed.");
    console.error(
      `Institution  ${JSON.stringify(terms.orgName)}\nTask         ${JSON.stringify(terms.action)}\nRequest      ${terms.id}\nProof:`,
    );
    return console.log(await sign(state.secret, terms));
  }
  console.error(usage);
  process.exitCode = 2;
}

main(process.argv.slice(2)).catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
