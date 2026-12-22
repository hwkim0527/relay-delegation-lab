// Make one verified member the operator who reviews institutions.
//   node scripts/operator.mjs <member ID>         show what would happen
//   node scripts/operator.mjs <member ID> --yes   do it
import { accounts, call, emulated, firestore, project } from "./google.mjs";

const [id, flag] = process.argv.slice(2);
const stop = (text) => {
  console.error(text);
  process.exit(1);
};
if (!/^[A-Za-z0-9_-]{20,80}$/.test(id || "") || (flag && flag !== "--yes"))
  stop("Usage: node scripts/operator.mjs <member ID> [--yes]");

const member = (await call(accounts + ":lookup", "POST", { localId: [id] }))
  .users?.[0];
if (!member) stop("No member has this ID.");
if (!member.emailVerified) stop("This member has not verified their email.");
const [name, domain] = member.email.split("@");
console.log(`Project   ${project}${emulated ? " (emulator)" : ""}`);
console.log(`Operator  ${name.slice(0, 2)}***@${domain}`);

if (flag !== "--yes") {
  console.log("Nothing was changed. Add --yes to confirm.");
} else {
  // Create only. Replacing an operator is a deliberate step in the console.
  await call(firestore + "/documents/control?documentId=owner", "POST", {
    fields: { uid: { stringValue: id } },
  }).catch((e) =>
    stop(e.status === 409 ? "An operator is already set." : e.message),
  );
  console.log("Operator set. Reload the portal to open the review tab.");
}
