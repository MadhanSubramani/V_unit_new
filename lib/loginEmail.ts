/**
 * Firebase Auth needs an email, but people log in with their username (and
 * several stored emails are mistyped). Each username maps to a fixed internal
 * address that never receives mail. KEEP IN SYNC with functions/src/loginEmail.ts.
 */
export type AuthEnv = "dev" | "prod";

export function loginEmailFor(username: string, env: AuthEnv): string {
  const local = Array.from(username.trim().toLowerCase())
    .map((ch) => (/[a-z0-9]/.test(ch) ? ch : `_${ch.codePointAt(0)!.toString(16)}`))
    .join("");
  return `${local}@${env === "dev" ? "dev." : ""}login.vunit.internal`;
}
