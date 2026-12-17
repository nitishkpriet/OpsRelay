import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runSeedResponder, SeedAccountError } from "./seed-admin.js";

async function main() {
  const result = await runSeedResponder();
  console.info(result.created
    ? "Local Responder account created."
    : "A Responder account with that email already exists; it was left unchanged.");
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  main().catch((error) => {
    console.error(error instanceof SeedAccountError
      ? error.message
      : "Responder seeding failed; credentials were not printed.");
    process.exitCode = 1;
  });
}
