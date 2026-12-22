// Publish the database rules, indexes and pages to the project in
// web.config.json.
//   node scripts/publish.mjs         build, compare with the live project
//   node scripts/publish.mjs --yes   publish the differences
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { call, emulated, firestore, project } from "./google.mjs";

const write = process.argv.includes("--yes");
if (emulated) throw Error("Publishing does not use emulators.");
const billing = execSync(
  `gcloud billing projects describe ${project} --format="value(billingEnabled)"`,
  { encoding: "utf8" },
).trim();
if (billing !== "False" && !process.argv.includes("--billing-ok"))
  throw Error(
    "This project can create charges. Add --billing-ok if you intend that.",
  );
execFileSync(process.execPath, ["build.mjs"], { stdio: "inherit" });
const settings = JSON.parse(await readFile("firebase.json", "utf8"));
console.log(`Project ${project}${write ? "" : " (comparison only)"}`);

// Rules first, so new pages never run against old rules.
const api = "https://firebaserules.googleapis.com/v1/";
const release = `projects/${project}/releases/cloud.firestore`;
const content = await readFile(settings.firestore.rules, "utf8");
const same = (a, b) =>
  a.replaceAll("\r\n", "\n") === b.replaceAll("\r\n", "\n");
const current = async () =>
  (await call(api + (await call(api + release)).rulesetName)).source.files[0]
    .content;
const live = await current().catch((e) => {
  if (e.status === 404) return null;
  throw e;
});
if (live !== null && same(live, content)) console.log("Rules    unchanged");
else {
  console.log("Rules    " + (write ? "publishing" : "would change"));
  if (write) {
    const { name } = await call(`${api}projects/${project}/rulesets`, "POST", {
      source: { files: [{ name: "firestore.rules", content }] },
    });
    const next = { name: release, rulesetName: name };
    if (live === null)
      await call(`${api}projects/${project}/releases`, "POST", next);
    else await call(api + release, "PATCH", { release: next });
    if (!same(await current(), content)) throw Error("Rules did not update.");
  }
}

const { indexes } = JSON.parse(
  await readFile(settings.firestore.indexes, "utf8"),
);
const shape = (i) =>
  i.fields
    .filter((f) => f.fieldPath !== "__name__")
    .map((f) => `${f.fieldPath} ${f.order}`)
    .join(", ");
for (const index of indexes) {
  const url = `${firestore}/collectionGroups/${index.collectionGroup}/indexes`;
  const found = ((await call(url)).indexes || []).some(
    (i) => shape(i) === shape(index),
  );
  const label = `${index.collectionGroup} (${shape(index)})`;
  if (found) console.log("Index    unchanged  " + label);
  else {
    console.log(`Index    ${write ? "creating" : "missing"}  ${label}`);
    if (write)
      await call(url, "POST", {
        queryScope: index.queryScope,
        fields: index.fields,
      });
  }
}

const site = `https://${project}.web.app/`;
const files = {},
  bodies = {};
// Only ship the named build outputs, never unrelated local files.
for (const name of [
  "agent.mjs",
  "index.html",
  "licenses.txt",
  "portal.css",
  "portal.js",
]) {
  if (!(await lstat("site/" + name)).isFile())
    throw Error("Expected a regular build output: " + name);
  const bytes = await readFile("site/" + name);
  const zipped = gzipSync(bytes, { level: 9 });
  const hash = createHash("sha256").update(zipped).digest("hex");
  files["/" + name] = hash;
  bodies[hash] = zipped;
  const old = await fetch(site + name, { cache: "no-store" });
  // Always read the body. An unread reply keeps this program from ending.
  const body = Buffer.from(await old.arrayBuffer());
  const equal = old.ok && body.equals(bytes);
  console.log(
    `Page     ${equal ? "unchanged" : write ? "publishing" : "would change"}  ${name}`,
  );
}
if (!write) {
  console.log("Nothing was changed. Add --yes to publish.");
} else {
  const hosting = "https://firebasehosting.googleapis.com/v1beta1/";
  const headers = settings.hosting.headers.map((rule) => ({
    glob: rule.source,
    headers: Object.fromEntries(rule.headers.map((h) => [h.key, h.value])),
  }));
  const version = (
    await call(`${hosting}sites/${project}/versions`, "POST", {
      config: { headers },
    })
  ).name;
  const plan = await call(`${hosting}${version}:populateFiles`, "POST", {
    files,
  });
  for (const hash of plan.uploadRequiredHashes || []) {
    if (
      !bodies[hash] ||
      !plan.uploadUrl.startsWith(
        "https://upload-firebasehosting.googleapis.com/",
      )
    )
      throw Error("Unexpected upload request.");
    await call(`${plan.uploadUrl}/${hash}`, "POST", bodies[hash], true);
  }
  await call(`${hosting}${version}?updateMask=status`, "PATCH", {
    status: "FINALIZED",
  });
  await call(
    `${hosting}sites/${project}/releases?versionName=${version}`,
    "POST",
    {},
  );
  console.log("Published " + site);
}
