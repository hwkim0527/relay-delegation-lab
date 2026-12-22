import { build } from "esbuild";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";

const out = "dist";
await mkdir(out, { recursive: true });
const html = await readFile("apps/web/index.html", "utf8");
const policy =
  "default-src 'self'; connect-src 'none'; img-src 'self' data:; base-uri 'none'; object-src 'none'; form-action 'none'";
await writeFile(
  out + "/index.html",
  html.replace(
    "<head>",
    `<head>
    <meta http-equiv="Content-Security-Policy" content="${policy}" />
    <meta name="referrer" content="no-referrer" />`,
  ),
);
await copyFile("apps/web/ui.css", out + "/ui.css");
await copyFile("apps/web/ticket.svg", out + "/ticket.svg");
await copyFile("node_modules/jsqr/dist/jsQR.js", out + "/jsQR.js");
const bundle = await build({
  entryPoints: ["apps/demo/index.js"],
  outfile: out + "/app.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "inline",
  metafile: true,
});

const licenses = {
  qrcode: "license",
  dijkstrajs: "LICENSE.md",
  jsqr: "LICENSE",
};
for (const input of Object.keys(bundle.metafile.inputs)) {
  const dep = input.split("node_modules/")[1]?.split("/")[0];
  if (dep && !Object.hasOwn(licenses, dep))
    throw Error("Missing license for " + dep);
}
let notices =
  "YesMyAgent · AI Delegation Lab\n\n" + (await readFile("LICENSE", "utf8"));
for (const [pkg, file] of Object.entries(licenses)) {
  notices +=
    "\n\n" +
    pkg +
    "\n\n" +
    (await readFile(`node_modules/${pkg}/${file}`, "utf8"));
}
await writeFile(out + "/licenses.txt", notices);

const assets = [
  "app.js",
  "index.html",
  "jsQR.js",
  "licenses.txt",
  "ticket.svg",
  "ui.css",
];
for (const file of await readdir(out, { withFileTypes: true })) {
  if (!file.isFile() || !assets.includes(file.name))
    throw Error("Unexpected demo asset: " + file.name);
}
console.log("Built browser demo in " + out);
