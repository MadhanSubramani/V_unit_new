import {
  collection,
  DocumentData,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  QueryConstraint,
  QueryDocumentSnapshot,
  startAfter,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";
import { FreightForward } from "@/types/freightForward";
import {
  getAllFreightRecords,
  markFreightSyncDirty,
} from "@/lib/freightForward/freightSyncStore";

const REF = () => collection(db, col("freightForward"));

/** Chunk size for full-collection / filtered scans. Keeps each read bounded. */
export const FREIGHT_CHUNK_SIZE = 500;

function docToRecord(
  docSnap: QueryDocumentSnapshot<DocumentData>
): FreightForward {
  return {
    id: docSnap.id,
    ...(docSnap.data() as Omit<FreightForward, "id">),
  };
}

async function fetchChunksWithConstraints(
  constraints: QueryConstraint[],
  chunkSize: number
): Promise<FreightForward[]> {
  const records: FreightForward[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

  for (;;) {
    const pageConstraints: QueryConstraint[] = [
      ...constraints,
      ...(cursor ? [startAfter(cursor)] : []),
      limit(chunkSize),
    ];
    const snap = await getDocs(query(REF(), ...pageConstraints));
    if (snap.empty) break;

    for (const docSnap of snap.docs) {
      records.push(docToRecord(docSnap));
    }

    if (snap.docs.length < chunkSize) break;
    cursor = snap.docs[snap.docs.length - 1] ?? null;
    if (!cursor) break;
  }

  return records;
}

/**
 * Reads a freightForward query in chunks until exhausted.
 * Replaces silent `limit(5000)` ceilings without changing caller UX.
 */
export async function fetchFreightForwardChunks(
  extraConstraints: QueryConstraint[] = [],
  options?: { chunkSize?: number }
): Promise<FreightForward[]> {
  const chunkSize = options?.chunkSize ?? FREIGHT_CHUNK_SIZE;
  const ordered = [...extraConstraints, orderBy(documentId())];
  return fetchChunksWithConstraints(ordered, chunkSize);
}

/** Active (non-deleted) import-flagged jobs, from the shared synced store. */
export function invalidateImportLinerCache() {
  markFreightSyncDirty();
}

export async function fetchAllImportLinerRecords(): Promise<FreightForward[]> {
  const all = await getAllFreightRecords();
  return all.filter((item) => item.useForImport && !item.isDeleted);
}

/**
 * Every freightForward job (incl. trashed) from the shared synced store:
 * IndexedDB copy + only changed jobs from the server (see freightSyncStore).
 * `fresh: true` always checks the server for changes first.
 */
export async function fetchAllFreightForwardRecords(
  options: { fresh?: boolean } = {}
): Promise<FreightForward[]> {
  return getAllFreightRecords(options);
}
