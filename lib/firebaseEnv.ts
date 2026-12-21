/**
 * Dev / prod data switch.
 *
 * Set `NEXT_PUBLIC_USE_DEV_DB=true` (recommended: in `.env.development.local`,
 * which only `next dev` loads) to make the whole app read and write the
 * `dev_`-prefixed copies of every Firestore collection, and upload new files
 * under the `dev/` folder in Storage. Production data is never touched.
 *
 * The value is inlined at build time, so it must be referenced literally.
 */
export const IS_DEV_DB = process.env.NEXT_PUBLIC_USE_DEV_DB === "true";

/** Which set of login accounts this build uses (dev accounts only see dev_ data). */
export const AUTH_ENV: "dev" | "prod" = IS_DEV_DB ? "dev" : "prod";

export const DEV_COLLECTION_PREFIX = "dev_";
export const DEV_STORAGE_PREFIX = "dev/";

/** Firestore collection name for the current mode (`users` → `dev_users` in dev). */
export function col(name: string): string {
  return IS_DEV_DB ? `${DEV_COLLECTION_PREFIX}${name}` : name;
}

/** Storage folder for new uploads in the current mode. */
export function storageFolder(folder: string): string {
  const clean = folder.replace(/^\/+/, "");
  return IS_DEV_DB ? `${DEV_STORAGE_PREFIX}${clean}` : clean;
}

/**
 * In dev mode only files uploaded from dev (under `dev/`) may be deleted.
 * Copied dev jobs still point at production attachments; those must survive.
 */
export function canDeleteStoragePath(fullPath: string): boolean {
  return !IS_DEV_DB || fullPath.startsWith(DEV_STORAGE_PREFIX);
}
