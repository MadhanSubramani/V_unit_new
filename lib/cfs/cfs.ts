import { db } from "../firebase";
import { addDoc, collection, deleteDoc, doc, getDocs, updateDoc } from "firebase/firestore";
import { Cfs } from "@/types/cfs";
import { cacheKeys, lookupCache } from "@/lib/cache/memoryCache";
import { col } from "@/lib/firebaseEnv";

async function fetchCfsFromFirestore(): Promise<Cfs[]> {
  const snapshot = await getDocs(collection(db, col("cfs")));
  return snapshot.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<Cfs, "id">),
  }));
}

export async function getCfsList(): Promise<Cfs[]> {
  return lookupCache.get(cacheKeys.cfs, fetchCfsFromFirestore) as Promise<Cfs[]>;
}

export function invalidateCfsCache() {
  lookupCache.invalidate(cacheKeys.cfs);
}

export async function createCfs(data: Omit<Cfs, "id">) {
  const result = await addDoc(collection(db, col("cfs")), {
    ...data,
    createdAt: new Date(),
  });
  invalidateCfsCache();
  return result;
}

export async function updateCfs(id: string, data: Partial<Cfs>) {
  await updateDoc(doc(db, col("cfs"), id), data);
  invalidateCfsCache();
}

export async function deleteCfs(id: string) {
  await deleteDoc(doc(db, col("cfs"), id));
  invalidateCfsCache();
}
