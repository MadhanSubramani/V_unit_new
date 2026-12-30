import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col } from "@/lib/firebaseEnv";
import { cacheKeys, lookupCache } from "@/lib/cache/memoryCache";
import { getDriverLoan } from "@/lib/drivers/driverLoan";
import { OUR_DRIVERS, OUR_DRIVER_SALARY } from "@/lib/drivers/ourDrivers";
import { formatRupees, squeeze } from "@/lib/import/bookingWorkflow";
import type { Driver, DriverLoan, DriverMonthPay } from "@/types/driver";

const REF = () => collection(db, col("drivers"));

/** Fields of the driver form; loans and monthly pay have their own functions. */
export type DriverDetails = Pick<Driver, "name" | "phone" | "monthlySalary">;

async function fetchDrivers(): Promise<Driver[]> {
  const snapshot = await getDocs(REF());
  return snapshot.docs
    .map((row) => ({ id: row.id, ...(row.data() as Omit<Driver, "id">) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Driver master, by name. */
export async function getDrivers(): Promise<Driver[]> {
  return lookupCache.get(cacheKeys.drivers, fetchDrivers) as Promise<Driver[]>;
}

/** Makes the next getDrivers() read the drivers again. */
export function invalidateDrivers() {
  lookupCache.invalidate(cacheKeys.drivers);
}

export async function createDriver(data: DriverDetails) {
  await addDoc(REF(), { ...data, createdAt: serverTimestamp() });
  invalidateDrivers();
}

/** Names of OUR_DRIVERS that are not in the master. */
export function pendingOurDrivers(drivers: Driver[]) {
  const names = new Set(drivers.map((driver) => squeeze(driver.name)));
  return OUR_DRIVERS.filter((name) => !names.has(squeeze(name)));
}

/** Adds the missing drivers; all of them or, when it fails, none. */
export async function addOurDrivers() {
  const batch = writeBatch(db);
  for (const name of pendingOurDrivers(await fetchDrivers())) {
    const driver: DriverDetails = { name, phone: "", monthlySalary: OUR_DRIVER_SALARY };
    batch.set(doc(REF()), { ...driver, createdAt: serverTimestamp() });
  }
  await batch.commit();
  invalidateDrivers();
}

export async function updateDriver(id: string, data: DriverDetails) {
  await updateDoc(doc(REF(), id), { ...data, updatedAt: serverTimestamp() });
  invalidateDrivers();
}

/** Bookings keep the name and number of a deleted driver. */
export async function deleteDriver(id: string) {
  await deleteDoc(doc(REF(), id));
  invalidateDrivers();
}

/** In a transaction, so two people changing the loan never take back more than was given. */
async function changeLoan(
  id: string,
  change: (driver: Driver) => Pick<Driver, "loans"> | Pick<Driver, "monthPay">
) {
  const ref = doc(REF(), id);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error("This driver is no longer in the driver master.");
    const driver = snapshot.data() as Driver;
    const patch = change(driver);
    const { left } = getDriverLoan({ ...driver, ...patch });
    if (left < 0) {
      throw new Error(
        `The deductions would be ${formatRupees(-left)} more than the loan given to ${driver.name}.`
      );
    }
    transaction.update(ref, { ...patch, updatedAt: serverTimestamp() });
  });
  invalidateDrivers();
}

export function addDriverLoan(id: string, loan: Omit<DriverLoan, "id">) {
  const row = { ...loan, id: doc(REF()).id };
  return changeLoan(id, (driver) => ({ loans: [...(driver.loans ?? []), row] }));
}

export function removeDriverLoan(id: string, loanId: string) {
  return changeLoan(id, (driver) => ({
    loans: (driver.loans ?? []).filter((loan) => loan.id !== loanId),
  }));
}

/** Allowance and loan deduction of one month (YYYY-MM), replacing what was entered before. */
export function saveDriverMonthPay(id: string, month: string, pay: DriverMonthPay) {
  return changeLoan(id, (driver) => ({ monthPay: { ...driver.monthPay, [month]: pay } }));
}
