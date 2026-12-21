import { initializeApp, getApps, FirebaseApp } from "firebase/app";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  Firestore,
} from "firebase/firestore";
import { getStorage, FirebaseStorage } from "firebase/storage";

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

export { db, storage };
