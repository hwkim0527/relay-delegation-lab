import { build } from "esbuild";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { portalLicenses } from "./scripts/licenses.mjs";

// `--emulate` needs no Firebase project and builds into local/.
const emulate = process.argv.includes("--emulate");
const dir = emulate ? "local" : "site";
const { emulators } = JSON.parse(await readFile("firebase.json", "utf8"));

let config = { apiKey: "demo-key", projectId: "demo-yesmyagent" };
let contact = "mailto:help@example.invalid";
if (!emulate) {
  const file = await readFile("web.config.json", "utf8").catch(() => {
    throw Error("Copy web.config.example.json to web.config.json first.");
  });
  ({ contact, ...config } = JSON.parse(file));
  if (!/^(https:\/\/|mailto:)\S+$/.test(contact || ""))
    throw Error(
      'web.config.json needs "contact": an https: or mailto: address where members can ask for deletion.',
    );
}

await mkdir(dir, { recursive: true });
for (const file of ["index.html", "portal.css"])
  await copyFile(file, dir + "/" + file);
const shared = { bundle: true, legalComments: "inline" };
const portal = await build({
  ...shared,
  metafile: true,
  banner: {
    js: "/*! YesMyAgent · Apache-2.0 · See licenses.txt for third-party notices. */",
  },
  entryPoints: ["portal.js"],
  minify: true,
  target: "es2022",
  outfile: dir + "/portal.js",
  define: {
    CONFIG: JSON.stringify(config),
    CONTACT: JSON.stringify(contact),
    EMULATORS: JSON.stringify(
      emulate
        ? { auth: emulators.auth.port, firestore: emulators.firestore.port }
        : null,
    ),
  },
});
const license = await readFile("../../LICENSE", "utf8");
await writeFile(
  dir + "/licenses.txt",
  await portalLicenses(license, portal.metafile.inputs),
);
// Keep the license with the standalone download, even if copied offline.
await build({
  ...shared,
  footer: { js: "\n/*! YesMyAgent agent · Apache-2.0\n" + license + "\n*/" },
  entryPoints: ["../../packages/proof/cli.ts"],
  platform: "node",
  format: "esm",
  target: "node20",
  outfile: dir + "/agent.mjs",
});
