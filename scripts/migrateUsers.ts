/**
 * Move users to Firebase Auth, keeping their current passwords (runs the
 * `migrateUsers` Cloud Function).
 *
 *   npm run auth:migrate -- --target=dev --admin=<admin username>
 *   npm run auth:migrate -- --target=dev --admin=<admin username> --remove-passwords
 *
 * The admin's current password is read from MIGRATE_ADMIN_PASSWORD or asked
 * for. Step 1 creates the logins; after confirming people can log in, step 2
 * (--remove-passwords) deletes the plain-text passwords from Firestore.
 */
import "./loadEnvLocal";

import { createInterface } from "node:readline/promises";
import { initializeApp } from "firebase/app";
import { getFunctions, httpsCallable } from "firebase/functions";

const args = process.argv.slice(2);
const target = args.find((arg) => arg.startsWith("--target="))?.split("=")[1] ?? "dev";
const adminUsername = args.find((arg) => arg.startsWith("--admin="))?.split("=").slice(1).join("=") ?? "";
const removePasswords = args.includes("--remove-passwords");

async function askPassword() {
  if (process.env.MIGRATE_ADMIN_PASSWORD) return process.env.MIGRATE_ADMIN_PASSWORD;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Current password for ${adminUsername}: `);
  rl.close();
  return answer;
}

async function main() {
  if (target !== "dev" && target !== "prod") throw new Error(`Unknown --target=${target}`);
  if (!adminUsername) throw new Error("Pass --admin=<admin username>.");
  const app = initializeApp({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  });
  const password = await askPassword();
  console.log(
    `Migrating ${target === "dev" ? "dev_users" : "users"} on ${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}` +
      (removePasswords ? " and removing plain-text passwords" : "") +
      "..."
  );
  const call = httpsCallable(getFunctions(app, "us-central1"), "migrateUsers", { timeout: 300_000 });
  const result = await call({ env: target, adminUsername, adminPassword: password, removePasswords });
  console.log(JSON.stringify(result.data, null, 2));
  process.exit(0);
}

main().catch((error) => {
  console.error("\nMigration failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
