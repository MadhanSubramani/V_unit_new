import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";
import { cacheKeys, lookupCache } from "@/lib/cache/memoryCache";
import { findVehicle } from "@/lib/import/bookingWorkflow";
import { OUR_VEHICLES } from "@/lib/vehicles/ourVehicles";
import type { Vehicle } from "@/types/vehicle";

const REF = () => collection(db, col("vehicles"));

async function fetchVehicles(): Promise<Vehicle[]> {
  const snapshot = await getDocs(REF());
  return snapshot.docs
    .map((row) => ({ id: row.id, ...(row.data() as Omit<Vehicle, "id">) }))
    .sort((a, b) => a.vehicleNo.localeCompare(b.vehicleNo));
}

/** Vehicle master, by number. */
export async function getVehicles(): Promise<Vehicle[]> {
  return lookupCache.get(cacheKeys.vehicles, fetchVehicles) as Promise<Vehicle[]>;
}

function invalidateVehicles() {
  lookupCache.invalidate(cacheKeys.vehicles);
}

export async function createVehicle(data: Omit<Vehicle, "id">) {
  await addDoc(REF(), { ...data, createdAt: serverTimestamp() });
  invalidateVehicles();
}

const DETAILS = ["vehicleType", "year", "make"] as const;

/** OUR_VEHICLES that are not in the master, or are there without details that the list has. */
export function pendingOurVehicles(vehicles: Vehicle[]) {
  return OUR_VEHICLES.flatMap((ours) => {
    const existing = findVehicle(vehicles, ours.vehicleNo);
    const blank = DETAILS.filter((key) => ours[key] && !existing?.[key]);
    return existing && !blank.length ? [] : [{ ours, existing, blank }];
  });
}

/** Adds the vehicles and fills in blank details; all of it or, when it fails, nothing. */
export async function addOurVehicles() {
  const batch = writeBatch(db);
  for (const { ours, existing, blank } of pendingOurVehicles(await fetchVehicles())) {
    if (existing) {
      const details = Object.fromEntries(blank.map((key) => [key, ours[key]]));
      batch.update(doc(REF(), existing.id!), { ...details, updatedAt: serverTimestamp() });
    } else {
      const vehicle: Omit<Vehicle, "id"> = { ...ours, supplierName: "", supplierPhone: "" };
      batch.set(doc(REF()), { ...vehicle, createdAt: serverTimestamp() });
    }
  }
  await batch.commit();
  invalidateVehicles();
}

export async function updateVehicle(id: string, data: Omit<Vehicle, "id">) {
  await updateDoc(doc(REF(), id), { ...data, updatedAt: serverTimestamp() });
  invalidateVehicles();
}

/** Bookings keep the vehicle number and supplier of a deleted vehicle. */
export async function deleteVehicle(id: string) {
  await deleteDoc(doc(REF(), id));
  invalidateVehicles();
}
