import { auth, db, functions } from "./firebase";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  type DocumentData,
  type Unsubscribe,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  RecaptchaVerifier,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signOut,
  updatePassword,
  type ConfirmationResult,
  type User as FirebaseUser,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { ImportModuleKey, AppModuleKey, ModuleAccessMap } from "@/types/importRoles";
import { AUTH_ENV, col } from "@/lib/firebaseEnv";
import { loginEmailFor } from "@/lib/loginEmail";
import { normalizeMobile } from "@/lib/mobile";

export interface LoginResult {
  success: boolean;
  user?: DocumentData;
  error?: string;
}

export interface User {
  id?: string;
  username: string;
  email: string;
  /** For "Forgot password" OTP, e.g. +919876543210. */
  mobile?: string;
  /** Only sent when creating a user or changing a password; never stored in Firestore. */
  password: string;
  role: "admin" | "user" | "accountant";
  importRoles?: ImportModuleKey[];
  appModules?: AppModuleKey[];
  /** Per-module "view" | "edit"; missing = edit. */
  moduleAccess?: ModuleAccessMap;
  importCfsNames?: string[];
  importSezNames?: string[];
  /** May create Import jobs with an MBL that another job already has. */
  allowDuplicateMbl?: boolean;
}

const SESSION_KEY = "user";

/** Profile data without the legacy plain-text password field. */
function withoutPassword(data: DocumentData): DocumentData {
  const copy = { ...data };
  delete copy.password;
  return copy;
}

// ── Session ────────────────────────────────────────────────────────────────

/**
 * The signed-in user's profile (users/{id} without any password), as the rest
 * of the app has always read it from sessionStorage("user").
 */
export async function loadSessionProfile(firebaseUser: FirebaseUser): Promise<DocumentData> {
  const token = await firebaseUser.getIdTokenResult();
  const userId = token.claims.userId;
  if (token.claims.env !== AUTH_ENV || typeof userId !== "string") {
    throw new Error("This account cannot be used here.");
  }
  const snap = await getDoc(doc(db, col("users"), userId));
  if (!snap.exists()) throw new Error("This account has been removed.");
  return { id: snap.id, ...withoutPassword(snap.data()) };
}

export function storeSessionProfile(profile: DocumentData) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(profile));
}

export function readSessionProfile(): DocumentData | null {
  try {
    const stored = sessionStorage.getItem(SESSION_KEY);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

/** Resolves once Firebase has restored (or not) the saved login. */
export function waitForAuthUser(): Promise<FirebaseUser | null> {
  return new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user);
    });
  });
}

/** Keeps the session profile in step with users/{id} (role or module changes apply live). */
export function watchSessionProfile(
  userId: string,
  onChange: (profile: DocumentData | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, col("users"), userId),
    (snap) => {
      if (!snap.exists()) return onChange(null);
      onChange({ id: snap.id, ...withoutPassword(snap.data()) });
    },
    () => undefined
  );
}

export async function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  await signOut(auth);
}

/** Username + password login through Firebase Auth. */
export async function loginWithCredentials(
  username: string,
  password: string
): Promise<LoginResult> {
  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      loginEmailFor(username, AUTH_ENV),
      password
    );
    const user = await loadSessionProfile(credential.user);
    return { success: true, user };
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    if (
      code === "auth/invalid-credential" ||
      code === "auth/wrong-password" ||
      code === "auth/user-not-found" ||
      code === "auth/invalid-email"
    ) {
      return { success: false, error: "Invalid username or password." };
    }
    if (code === "auth/user-disabled") {
      return { success: false, error: "This account has been disabled." };
    }
    if (code === "auth/too-many-requests") {
      return { success: false, error: "Too many attempts. Please wait a minute and try again." };
    }
    if (code === "auth/network-request-failed") {
      return { success: false, error: "No connection. Check your internet and try again." };
    }
    await signOut(auth).catch(() => undefined);
    console.error("Login error:", err);
    return {
      success: false,
      error: err instanceof Error && !code ? err.message : "Something went wrong. Please try again.",
    };
  }
}

// ── User management (admins; runs in Cloud Functions) ────────────────────────

function toProfile(user: Partial<User>) {
  const profile: Partial<User> = { ...user };
  delete profile.password;
  delete profile.id;
  return profile;
}

// CREATE USER
export async function createUser(user: User) {
  const call = httpsCallable<unknown, { id: string }>(functions, "adminCreateUser");
  const result = await call({ env: AUTH_ENV, user: toProfile(user), password: user.password });
  return result.data;
}

// GET USERS
export async function getUsers() {
  const snapshot = await getDocs(collection(db, col("users")));

  return snapshot.docs.map((d) => ({ id: d.id, ...withoutPassword(d.data()) }));
}

// UPDATE USER (password is changed only when a new one is entered)
export async function updateUserData(id: string, data: Partial<User>) {
  const call = httpsCallable<unknown, { id: string }>(functions, "adminUpdateUser");
  await call({
    env: AUTH_ENV,
    id,
    user: toProfile(data),
    password: data.password?.trim() ? data.password : undefined,
  });
}

// DELETE USER
export async function deleteUserData(id: string) {
  const call = httpsCallable<unknown, { id: string }>(functions, "adminDeleteUser");
  await call({ env: AUTH_ENV, id });
}

// ── Forgot password (mobile OTP) ────────────────────────────────────────────

function friendlyOtpError(err: unknown, fallback: string): Error {
  const code = (err as { code?: string }).code ?? "";
  const messages: Record<string, string> = {
    "functions/not-found": (err as Error).message,
    "auth/invalid-verification-code": "That OTP is not correct. Check the SMS and try again.",
    "auth/code-expired": "This OTP has expired. Request a new one.",
    "auth/too-many-requests": "Too many attempts. Please wait a while and try again.",
    "auth/quota-exceeded": "SMS limit reached for now. Please try again later or ask an admin.",
    "auth/invalid-phone-number": "Enter a valid mobile number.",
    "auth/captcha-check-failed": "Verification failed. Reload the page and try again.",
    "auth/network-request-failed": "No connection. Check your internet and try again.",
    "auth/weak-password": "Password must be at least 6 characters.",
  };
  if (!messages[code]) console.error("[password reset]", err);
  return new Error(messages[code] ?? (code ? `${fallback} (${code})` : fallback));
}

/** Visible "I'm not a robot" reCAPTCHA that Firebase requires before sending an SMS. */
export function createOtpVerifier(
  container: HTMLElement,
  handlers: { onSolved: () => void; onExpired: () => void }
) {
  return new RecaptchaVerifier(auth, container, {
    size: "normal",
    callback: handlers.onSolved,
    "expired-callback": handlers.onExpired,
  });
}

/** Step 1: check username + mobile, then Firebase sends the OTP by SMS. */
export async function sendPasswordResetOtp(
  username: string,
  mobile: string,
  verifier: RecaptchaVerifier
): Promise<ConfirmationResult> {
  const normalized = normalizeMobile(mobile);
  if (!username.trim() || !normalized) {
    throw new Error("Enter your username and a valid mobile number.");
  }
  try {
    const check = httpsCallable(functions, "checkResetMobile");
    await check({ env: AUTH_ENV, username: username.trim(), mobile: normalized });
    return await signInWithPhoneNumber(auth, normalized, verifier);
  } catch (err) {
    throw friendlyOtpError(err, "Could not send the OTP. Please try again.");
  }
}

/** Step 2: verify the OTP; the user is then signed in to their own account. */
export async function confirmPasswordResetOtp(confirmation: ConfirmationResult, code: string) {
  try {
    const credential = await confirmation.confirm(code.trim());
    return await loadSessionProfile(credential.user);
  } catch (err) {
    await signOut(auth).catch(() => undefined);
    if (err instanceof Error && !(err as { code?: string }).code) throw err;
    throw friendlyOtpError(err, "Could not verify the OTP. Please try again.");
  }
}

/** Step 3: set the new password for the account verified by OTP. */
export async function setNewPassword(newPassword: string) {
  const user = auth.currentUser;
  if (!user) throw new Error("Your session expired. Start again.");
  if (newPassword.length < 6) throw new Error("Password must be at least 6 characters.");
  try {
    await updatePassword(user, newPassword);
  } catch (err) {
    throw friendlyOtpError(err, "Could not update the password. Please try again.");
  }
}
