/**
 * User management for V-Unit Operations (Firebase Auth + Firestore profile).
 *
 * - Each Firestore user document `users/{id}` (or `dev_users/{id}` in dev) has
 *   a Firebase Auth account with uid `{id}` (dev: `dev_{id}`) and the internal
 *   login email from loginEmail.ts. Passwords live only in Firebase Auth.
 * - Custom claims { env, userId, role } let security rules check access
 *   without extra document reads.
 * - Profiles can only be written here (rules deny client writes to users).
 */
import { initializeApp } from "firebase-admin/app";
import { getAuth, type UserRecord } from "firebase-admin/auth";
import { FieldValue, getFirestore, type DocumentSnapshot } from "firebase-admin/firestore";
import { setGlobalOptions } from "firebase-functions/v2";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { ICEGATE_RUN_OPTIONS, forceIcegateUpdate, icegateEnv } from "./icegateInbox";
import { loginEmailFor, type AuthEnv } from "./loginEmail";
import { normalizeMobile } from "./mobile";
import { MAX_SENDERS, allowedSenders, saveAllowedSenders, whatsappEnv } from "./whatsappSenders";

export { sendAccountsMail } from "./accountsMail";
export { whatsappWebhook } from "./whatsappWebhook";
export { icegateInbox } from "./icegateInbox";
export { portOutTracking } from "./portOutTracking";

initializeApp();
setGlobalOptions({ region: "us-central1", maxInstances: 5 });

const db = getFirestore();
const auth = getAuth();

const ROLES = ["admin", "user", "accountant"] as const;
type Role = (typeof ROLES)[number];

type ProfileInput = {
  username?: string;
  email?: string;
  /** Used for "Forgot password" OTP. Empty string removes it. */
  mobile?: string | null;
  role?: string;
  importRoles?: string[];
  appModules?: string[];
  /** { [moduleKey]: "view" | "edit" } */
  moduleAccess?: Record<string, unknown>;
  importCfsNames?: string[];
  importSezNames?: string[];
  allowDuplicateMbl?: boolean;
};

// ── helpers ────────────────────────────────────────────────────────────────

function parseEnv(value: unknown): AuthEnv {
  if (value === "dev" || value === "prod") return value;
  throw new HttpsError("invalid-argument", "Unknown environment.");
}

const usersCollection = (env: AuthEnv) => db.collection(env === "dev" ? "dev_users" : "users");
const authUid = (env: AuthEnv, userId: string) => (env === "dev" ? `dev_${userId}` : userId);

function isAdminCaller(request: CallableRequest, env: AuthEnv) {
  const token = request.auth?.token;
  if (!token || token.role !== "admin") return false;
  // Live admins may also manage the dev copy.
  return token.env === env || (token.env === "prod" && env === "dev");
}

function assertAdmin(request: CallableRequest, env: AuthEnv) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Please log in again.");
  if (!isAdminCaller(request, env)) {
    throw new HttpsError("permission-denied", "Only admins can manage users.");
  }
}

function cleanList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "")
    : [];
}

/** Keep only { key: "view" | "edit" } pairs. */
function cleanModuleAccess(value: unknown): Record<string, "view" | "edit"> {
  const out: Record<string, "view" | "edit"> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, level] of Object.entries(value as Record<string, unknown>)) {
    if (/^[a-z_]{1,40}$/.test(key) && (level === "view" || level === "edit")) out[key] = level;
  }
  return out;
}

function cleanProfile(input: ProfileInput, partial: boolean) {
  const profile: Record<string, unknown> = {};
  if (!partial || input.username !== undefined) {
    const username = String(input.username ?? "").trim();
    if (!username) throw new HttpsError("invalid-argument", "Username is required.");
    profile.username = username;
  }
  if (!partial || input.email !== undefined) {
    const email = String(input.email ?? "").trim();
    if (!email) throw new HttpsError("invalid-argument", "Email is required.");
    profile.email = email;
  }
  if (!partial || input.mobile !== undefined) {
    const raw = String(input.mobile ?? "").trim();
    const mobile = raw ? normalizeMobile(raw) : null;
    if (raw && !mobile) throw new HttpsError("invalid-argument", "Enter a valid mobile number.");
    profile.mobile = mobile;
  }
  if (!partial || input.role !== undefined) {
    if (!ROLES.includes(input.role as Role)) throw new HttpsError("invalid-argument", "Unknown role.");
    profile.role = input.role;
  }
  for (const key of ["importRoles", "appModules", "importCfsNames", "importSezNames"] as const) {
    if (!partial || input[key] !== undefined) profile[key] = cleanList(input[key]);
  }
  if (!partial || input.moduleAccess !== undefined) {
    profile.moduleAccess = cleanModuleAccess(input.moduleAccess);
  }
  if (!partial || input.allowDuplicateMbl !== undefined) {
    profile.allowDuplicateMbl = input.allowDuplicateMbl === true;
  }
  return profile;
}

function assertPassword(password: unknown): string {
  const value = String(password ?? "");
  if (value.length < 6) throw new HttpsError("invalid-argument", "Password must be at least 6 characters.");
  return value;
}

async function assertUnique(env: AuthEnv, profile: Record<string, unknown>, exceptId?: string) {
  const snap = await usersCollection(env).get();
  const lower = (value: unknown) => String(value ?? "").trim().toLowerCase();
  for (const docSnap of snap.docs) {
    if (docSnap.id === exceptId) continue;
    const data = docSnap.data();
    if (profile.username !== undefined && lower(data.username) === lower(profile.username)) {
      throw new HttpsError("already-exists", "This username is already in use.");
    }
    if (profile.email !== undefined && lower(data.email) === lower(profile.email)) {
      throw new HttpsError("already-exists", "This email is already in use.");
    }
    if (profile.mobile && normalizeMobile(data.mobile) === profile.mobile) {
      throw new HttpsError("already-exists", "This mobile number is already used by another user.");
    }
  }
}

async function getAuthUser(uid: string): Promise<UserRecord | null> {
  try {
    return await auth.getUser(uid);
  } catch (error) {
    if ((error as { code?: string }).code === "auth/user-not-found") return null;
    throw error;
  }
}

async function setClaims(env: AuthEnv, userId: string, role: unknown) {
  await auth.setCustomUserClaims(authUid(env, userId), {
    env,
    userId,
    role: ROLES.includes(role as Role) ? role : "user",
  });
}

/**
 * Link (or unlink with null) the mobile number used for OTP. Firebase allows a
 * number on one account only: a live account takes it over from its own dev
 * copy; any other clash is reported.
 */
async function syncMobile(env: AuthEnv, userId: string, mobile: string | null) {
  const uid = authUid(env, userId);
  try {
    await auth.updateUser(uid, { phoneNumber: mobile });
  } catch (error) {
    if ((error as { code?: string }).code !== "auth/phone-number-already-exists" || !mobile) throw error;
    const holder = await auth.getUserByPhoneNumber(mobile);
    if (env === "prod" && holder.uid === authUid("dev", userId)) {
      await auth.updateUser(holder.uid, { phoneNumber: null });
      await auth.updateUser(uid, { phoneNumber: mobile });
      return;
    }
    throw new HttpsError(
      "already-exists",
      holder.uid === authUid("prod", userId)
        ? "This mobile number is linked to this user's live account."
        : "This mobile number is already used by another user."
    );
  }
}

/** Create or update the Auth account behind a profile. */
async function upsertAuthAccount(
  env: AuthEnv,
  userId: string,
  username: string,
  password: string | null
) {
  const uid = authUid(env, userId);
  const email = loginEmailFor(username, env);
  const existing = await getAuthUser(uid);
  if (existing) {
    await auth.updateUser(uid, {
      email,
      displayName: username,
      ...(password ? { password } : {}),
    });
    return "updated" as const;
  }
  if (!password) return "missing" as const;
  await auth.createUser({ uid, email, password, displayName: username });
  return "created" as const;
}

// ── callables ──────────────────────────────────────────────────────────────

export const adminCreateUser = onCall(async (request) => {
  const env = parseEnv(request.data?.env);
  assertAdmin(request, env);
  const profile = cleanProfile(request.data?.user ?? {}, false);
  if (!profile.mobile) {
    throw new HttpsError("invalid-argument", "Mobile number is required (used for password reset OTP).");
  }
  const password = assertPassword(request.data?.password);
  await assertUnique(env, profile);

  const ref = usersCollection(env).doc();
  await upsertAuthAccount(env, ref.id, profile.username as string, password);
  try {
    if (profile.mobile) await syncMobile(env, ref.id, profile.mobile as string);
    await setClaims(env, ref.id, profile.role);
    const { mobile, ...rest } = profile;
    await ref.set({
      ...rest,
      ...(mobile ? { mobile } : {}),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: request.auth?.token.name ?? request.auth?.uid ?? "",
    });
  } catch (error) {
    await auth.deleteUser(authUid(env, ref.id)).catch(() => undefined);
    throw error;
  }
  return { id: ref.id };
});

export const adminUpdateUser = onCall(async (request) => {
  const env = parseEnv(request.data?.env);
  assertAdmin(request, env);
  const id = String(request.data?.id ?? "");
  const ref = usersCollection(env).doc(id);
  const snap = await ref.get();
  if (!id || !snap.exists) throw new HttpsError("not-found", "User not found.");

  const profile = cleanProfile(request.data?.user ?? {}, true);
  await assertUnique(env, profile, id);
  const rawPassword = request.data?.password;
  const password = rawPassword ? assertPassword(rawPassword) : null;

  const merged = { ...snap.data(), ...profile };
  const result = await upsertAuthAccount(env, id, String(merged.username), password);
  if (result === "missing") {
    throw new HttpsError(
      "failed-precondition",
      "This user has no login yet. Enter a password to create it."
    );
  }
  if (profile.mobile !== undefined) await syncMobile(env, id, (profile.mobile as string | null) ?? null);
  await setClaims(env, id, merged.role);
  await ref.update({
    ...profile,
    ...(profile.mobile !== undefined ? { mobile: profile.mobile ?? FieldValue.delete() } : {}),
    password: FieldValue.delete(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { id };
});

export const adminDeleteUser = onCall(async (request) => {
  const env = parseEnv(request.data?.env);
  assertAdmin(request, env);
  const id = String(request.data?.id ?? "");
  if (!id) throw new HttpsError("invalid-argument", "User id is required.");
  if (request.auth?.token.userId === id && request.auth?.token.env === env) {
    throw new HttpsError("failed-precondition", "You cannot delete your own account.");
  }
  await auth.deleteUser(authUid(env, id)).catch((error) => {
    if ((error as { code?: string }).code !== "auth/user-not-found") throw error;
  });
  await usersCollection(env).doc(id).delete();
  return { id };
});

/**
 * One-time move of existing users to Firebase Auth, keeping their current
 * passwords. Step 1 (removePasswords=false) creates/updates every account.
 * Step 2 (removePasswords=true) deletes the plain-text passwords once logins
 * are confirmed. Allowed for a signed-in admin, or — before anyone has an
 * account — by giving an admin's current username and password.
 */
export const migrateUsers = onCall({ timeoutSeconds: 300 }, async (request) => {
  const env = parseEnv(request.data?.env);
  const snap = await usersCollection(env).get();

  if (!isAdminCaller(request, env)) {
    const username = String(request.data?.adminUsername ?? "").trim();
    const password = String(request.data?.adminPassword ?? "");
    const admin = snap.docs.find(
      (docSnap) =>
        String(docSnap.get("username") ?? "").trim() === username &&
        docSnap.get("role") === "admin" &&
        typeof docSnap.get("password") === "string" &&
        docSnap.get("password") === password
    );
    if (!username || !password || !admin) {
      throw new HttpsError(
        "permission-denied",
        "Admin username or password is incorrect (or users are already migrated — log in and run it as admin)."
      );
    }
  }

  const removePasswords = request.data?.removePasswords === true;
  const report = {
    created: 0,
    updated: 0,
    passwordsRemoved: 0,
    noPassword: [] as string[],
    failed: [] as { username: string; error: string }[],
  };

  for (const docSnap of snap.docs as DocumentSnapshot[]) {
    const data = docSnap.data() ?? {};
    const username = String(data.username ?? "").trim();
    try {
      const password =
        typeof data.password === "string" && data.password.length >= 6 ? data.password : null;
      const result = await upsertAuthAccount(env, docSnap.id, username, password);
      if (result === "missing") {
        report.noPassword.push(username || docSnap.id);
        continue;
      }
      report[result] += 1;
      await setClaims(env, docSnap.id, data.role);
      if (removePasswords && data.password !== undefined) {
        await docSnap.ref.update({ password: FieldValue.delete() });
        report.passwordsRemoved += 1;
      }
    } catch (error) {
      report.failed.push({
        username: username || docSnap.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return report;
});

/**
 * Mobile numbers whose WhatsApp truck messages are accepted. Without `numbers`
 * it only returns the list; with them it replaces the list first.
 */
export const adminWhatsappSenders = onCall(async (request) => {
  const env = parseEnv(request.data?.env);
  if (!request.auth) throw new HttpsError("unauthenticated", "Please log in again.");
  if (!isAdminCaller(request, env)) {
    throw new HttpsError("permission-denied", "Only admins can manage WhatsApp numbers.");
  }
  const input: unknown = request.data?.numbers;
  if (input !== undefined) {
    if (!Array.isArray(input)) throw new HttpsError("invalid-argument", "Numbers are missing.");
    const numbers = input.map((value) => {
      const mobile = normalizeMobile(String(value ?? ""));
      if (!mobile) throw new HttpsError("invalid-argument", `"${value}" is not a valid mobile number.`);
      return mobile;
    });
    if (new Set(numbers).size !== numbers.length) {
      throw new HttpsError("invalid-argument", "This number is already in the list.");
    }
    if (numbers.length > MAX_SENDERS) {
      throw new HttpsError("invalid-argument", `Only ${MAX_SENDERS} numbers are allowed.`);
    }
    const userId = String(request.auth.token.userId ?? "");
    const callerEnv: AuthEnv = request.auth.token.env === "prod" ? "prod" : "dev";
    const profile = userId ? await usersCollection(callerEnv).doc(userId).get() : null;
    await saveAllowedSenders(env, numbers, String(profile?.get("username") ?? "Admin"));
  }
  return {
    ...(await allowedSenders(env)),
    max: MAX_SENDERS,
    // The webhook updates only one set of data; the other site's list is not used.
    inUse: whatsappEnv() === env,
  };
});

/**
 * "Update now" on the Users page: tries every waiting ICEGATE mail at once, instead
 * of when its job is next saved or its daily try comes.
 */
export const adminIcegateUpdate = onCall(ICEGATE_RUN_OPTIONS, async (request) => {
  const env = parseEnv(request.data?.env);
  if (!request.auth) throw new HttpsError("unauthenticated", "Please log in again.");
  if (!isAdminCaller(request, env)) {
    throw new HttpsError("permission-denied", "Only admins can update from ICEGATE mails.");
  }
  // The mails update only the data of ICEGATE_ENV. For now the button on the dev site
  // updates live data too, on purpose; the page says so.
  if (env === "prod" && icegateEnv() !== "prod") {
    throw new HttpsError("failed-precondition", "ICEGATE mails do not update the live site at the moment.");
  }
  const { userId, env: userEnv } = request.auth.token;
  return forceIcegateUpdate(`${userEnv}:${userId ?? ""}`);
});

/**
 * Forgot password, step 1: confirm the username and mobile number belong
 * together before Firebase sends an OTP to that number. Gives the same answer
 * for any mismatch so it does not reveal which part was wrong.
 */
export const checkResetMobile = onCall(async (request) => {
  const env = parseEnv(request.data?.env);
  const username = String(request.data?.username ?? "").trim().toLowerCase();
  const mobile = normalizeMobile(String(request.data?.mobile ?? ""));
  const mismatch = new HttpsError(
    "not-found",
    "This username and mobile number don't match. Ask an admin to check your mobile number."
  );
  if (!username || !mobile) throw mismatch;

  const snap = await usersCollection(env).get();
  const match = snap.docs.find(
    (docSnap) => String(docSnap.get("username") ?? "").trim().toLowerCase() === username
  );
  if (!match || normalizeMobile(match.get("mobile")) !== mobile) throw mismatch;
  const account = await getAuthUser(authUid(env, match.id));
  if (!account || account.phoneNumber !== mobile) throw mismatch;
  return { mobile };
});
