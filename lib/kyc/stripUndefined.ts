/**
 * Only literal objects (`{}`) are cleaned recursively. Firestore values —
 * serverTimestamp(), deleteField(), arrayUnion(), Timestamp — are class
 * instances and are passed through untouched (rebuilding them as plain maps
 * corrupts the stored value).
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Firestore rejects `undefined` field values — omit them before writes. */
export function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;

    if (Array.isArray(value)) {
      result[key] = value.map((item) =>
        isPlainObject(item) ? stripUndefined(item) : item
      );
      continue;
    }

    if (isPlainObject(value)) {
      result[key] = stripUndefined(value);
      continue;
    }

    result[key] = value;
  }

  return result;
}
