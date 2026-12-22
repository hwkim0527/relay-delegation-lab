import { execSync } from "node:child_process";
import { readFile } from "node:fs/promises";

// Uses the Google account already signed in to the gcloud command line tool.
// With emulator variables set, everything stays on this computer.
const store = process.env.FIRESTORE_EMULATOR_HOST;
const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
export const emulated = !!store;
if (emulated && !auth) throw Error("Start the auth emulator too.");

export const project = emulated
  ? process.env.GCLOUD_PROJECT
  : JSON.parse(await readFile("web.config.json", "utf8")).projectId;
if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project))
  throw Error("Unexpected project ID.");
if (emulated && !project.startsWith("demo-"))
  throw Error("Emulators need a demo- project.");

export const firestore =
  (emulated ? `http://${store}` : "https://firestore.googleapis.com") +
  `/v1/projects/${project}/databases/(default)`;
export const accounts =
  (emulated ? `http://${auth}/` : "https://") +
  `identitytoolkit.googleapis.com/v1/projects/${project}/accounts`;

const token = emulated
  ? "owner"
  : execSync("gcloud auth print-access-token", { encoding: "utf8" }).trim();

export async function call(url, method = "GET", data, raw = false) {
  const response = await fetch(url, {
    method,
    headers: {
      authorization: "Bearer " + token,
      "x-goog-user-project": project,
      "content-type": raw ? "application/octet-stream" : "application/json",
    },
    body: data && (raw ? data : JSON.stringify(data)),
    signal: AbortSignal.timeout(60000),
  });
  const text = await response.text();
  if (!response.ok) {
    const error = Error(`${method} ${new URL(url).pathname}: ${text}`);
    error.status = response.status;
    throw error;
  }
  return text ? JSON.parse(text) : {};
}
