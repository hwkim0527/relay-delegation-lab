import { readFile } from "node:fs/promises";

// Firebase's npm tarballs omit the repository license. Preserve the full
// upstream file, including its protobuf exception, for the reviewed release.
const sdk = "13.5.1";
const firebasePackages = new Set([
  "firebase",
  "@firebase/app",
  "@firebase/auth",
  "@firebase/component",
  "@firebase/firestore",
  "@firebase/logger",
  "@firebase/util",
  "@firebase/webchannel-wrapper",
]);
const notices = {
  idb: ["ISC", "LICENSE"],
  re2js: ["MIT", "LICENSE"],
  tslib: ["0BSD", "LICENSE.txt", "CopyrightNotice.txt"],
};

export async function portalLicenses(license, inputs) {
  const sections = ["YesMyAgent · Portal · Apache-2.0", license];
  const sdkModules = [];
  const dirs = new Set();
  for (const input of Object.keys(inputs)) {
    if (!input.includes("node_modules/")) continue;
    const match = input.match(/^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//);
    if (
      !match ||
      match[1].includes("..") ||
      !match[1].startsWith("node_modules/")
    )
      throw Error("Review dependency path: " + input);
    dirs.add(match[1]);
  }
  for (const dir of [...dirs].sort()) {
    const pkg = JSON.parse(await readFile(dir + "/package.json", "utf8"));
    const title = pkg.name + "@" + pkg.version;
    if (firebasePackages.has(pkg.name) && pkg.license === "Apache-2.0") {
      if (pkg.name === "firebase" && pkg.version !== sdk)
        throw Error("Review firebase-LICENSE.txt for " + title);
      sdkModules.push(title);
      continue;
    }
    if (
      !Object.hasOwn(notices, pkg.name) ||
      notices[pkg.name][0] !== pkg.license
    )
      throw Error("Review missing or changed license: " + title);
    sections.push(title + " · " + pkg.license);
    for (const file of notices[pkg.name].slice(1))
      sections.push(await readFile(dir + "/" + file, "utf8"));
  }
  if (sdkModules.length)
    sections.push(
      sdkModules.join("\n"),
      "https://github.com/firebase/firebase-js-sdk/blob/firebase@" +
        sdk +
        "/LICENSE",
      await readFile("firebase-LICENSE.txt", "utf8"),
    );
  return sections.join("\n\n");
}
