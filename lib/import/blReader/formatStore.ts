import { collection, doc, getDocs, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";
import type { BlFormat } from "@/lib/import/blReader/formats";

/**
 * BL layouts learned from saved jobs, shared by all users. Only places on the
 * page and form wording are stored, never details from a customer's BL.
 */
type StoredFormat = BlFormat & { updatedAt?: { toMillis?: () => number } };

/** Learned layouts, newest first. Reading a BL still works without them. */
export async function getLearnedFormats(): Promise<BlFormat[]> {
  try {
    const snapshot = await getDocs(collection(db, col("blFormats")));
    return snapshot.docs
      .map((entry) => entry.data() as StoredFormat)
      .filter((format) => format.spots && Array.isArray(format.labels))
      .sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
  } catch (error) {
    console.error("getLearnedFormats", error);
    return [];
  }
}

export async function saveLearnedFormat(format: BlFormat, username: string) {
  // The same layout learned again replaces the earlier copy.
  const id = Object.entries(format.spots)
    .map(([key, spot]) => `${key}-${Math.round(spot.x * 100)}-${Math.round(spot.y * 100)}`)
    .sort()
    .join("_");
  await setDoc(doc(db, col("blFormats"), id), {
    ...format,
    updatedBy: username,
    updatedAt: serverTimestamp(),
  });
}
