/**
 * Optional sign-in for maintenance scripts, needed once security rules
 * require a login. Set in your shell (never commit these):
 *   SCRIPT_ADMIN_USERNAME=<admin username>  SCRIPT_ADMIN_PASSWORD=<password>
 * Tries the live admin account first (it may also maintain dev_ data), then
 * the dev copy of the same admin.
 */
import type { FirebaseApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { loginEmailFor, type AuthEnv } from "../lib/loginEmail";

export async function signInScriptAdmin(app: FirebaseApp): Promise<AuthEnv | null> {
  const username = process.env.SCRIPT_ADMIN_USERNAME?.trim();
  const password = process.env.SCRIPT_ADMIN_PASSWORD ?? "";
  if (!username || !password) {
    console.log("(no SCRIPT_ADMIN_USERNAME / SCRIPT_ADMIN_PASSWORD set — running without login)");
    return null;
  }
  const auth = getAuth(app);
  for (const env of ["prod", "dev"] as const) {
    try {
      await signInWithEmailAndPassword(auth, loginEmailFor(username, env), password);
      console.log(`Signed in as ${username} (${env} account)`);
      return env;
    } catch {
      // try the next account set
    }
  }
  throw new Error(`Could not sign in as ${username} with the given password.`);
}
