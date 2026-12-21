import { initializeApp, getApps, FirebaseApp } from "firebase/app";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  Firestore,
} from "firebase/firestore";
import { getStorage, FirebaseStorage } from "firebase/storage";
import { getAuth, type Auth } from "firebase/auth";
import { getFunctions, type Functions } from "firebase/functions";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const isNewApp = !getApps().length;
const app: FirebaseApp = isNewApp ? initializeApp(firebaseConfig) : getApps()[0];

/**
 * In the browser, keep an IndexedDB cache shared across tabs. Live listeners
 * then open instantly from cache and Firestore only sends documents that
 * changed since the last visit. Server-side prerender / HMR re-evaluation
 * fall back to the default in-memory instance.
 */
function createDb(): Firestore {
  if (typeof window === "undefined" || !isNewApp) return getFirestore(app);
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    return getFirestore(app);
  }
}

const db: Firestore = createDb();
const storage: FirebaseStorage = getStorage(app);

/** Firebase Auth (default persistence keeps users logged in until Logout). */
const auth: Auth = getAuth(app);
/** Callable Cloud Functions (user management) — same region as functions/. */
const functions: Functions = getFunctions(app, "us-central1");

export { db, storage, auth, functions };
