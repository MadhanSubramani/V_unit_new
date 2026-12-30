import { doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { col, IS_DEV_DB } from "@/lib/firebaseEnv";
import { addDriverLoan, createDriver, getDrivers, type DriverDetails } from "@/lib/drivers/drivers";
import {
  createImportLinerJob,
  getFreightForwardById,
  saveImportBooking,
  saveImportTransportDraft,
} from "@/lib/freightForward/freightForward";
import { findVehicle, getBookingForm, type BookingForm } from "@/lib/import/bookingWorkflow";
import { localDay } from "@/lib/import/etaGroups";
import { getKyc } from "@/lib/kyc/getKyc";
import { createVehicle, getVehicles } from "@/lib/vehicles/vehicles";
import type { FreightForward, FreightForwardFormData, ImportTruckDetail } from "@/types/freightForward";
import type { Vehicle } from "@/types/vehicle";

/**
 * Sample drivers, vehicles and Import jobs for trying out Bookings, on dev data only.
 * Delete this file, and isBookingTest, when the samples are no longer needed.
 * Routes name no tracked port: portOutTracking would look the made-up containers up.
 */

const DRIVERS: DriverDetails[] = [
  { name: "TEST MURUGAN", phone: "9000000001", monthlySalary: 22000 },
  { name: "TEST SELVAM", phone: "9000000002", monthlySalary: 24500 },
  { name: "TEST RAJESH", phone: "9000000003", monthlySalary: 21000 },
  { name: "TEST KUMAR", phone: "9000000004", monthlySalary: 26000 },
  { name: "TEST VENKAT", phone: "9000000005", monthlySalary: 23000 },
];

/** Given to the drivers with these numbers, unless they have a loan already. */
const LOANS: Record<string, number> = { "9000000001": 20000, "9000000005": 12000 };

/** The other vehicles of the samples are not in the vehicle master. */
const VEHICLES: Omit<Vehicle, "id">[] = [
  { vehicleNo: "TN 04BH 1001", supplierName: "", supplierPhone: "" },
  { vehicleNo: "TN 05AB 1002", supplierName: "", supplierPhone: "" },
  { vehicleNo: "TN 07EF 1006", supplierName: "", supplierPhone: "" },
  { vehicleNo: "TN 08GH 1008", supplierName: "", supplierPhone: "" },
  { vehicleNo: "MH 31GH 1007", supplierName: "TEST ZEENATH", supplierPhone: "9000000097" },
  { vehicleNo: "AP 39TC 1009", supplierName: "TEST ZEENATH", supplierPhone: "9000000097" },
];

type Sample = {
  mbl: string;
  eta: string;
  consignee: string;
  client: string;
  goods: string;
  vessel: string;
  trucks: ImportTruckDetail[];
  /** Amounts of a booking that is already created. */
  booking?: Partial<BookingForm>;
};

const SAMPLES: Sample[] = [
  {
    // As WhatsApp messages usually come: a phone number and no driver name.
    mbl: "BOOKTEST01",
    eta: "2027-01-05",
    consignee: "TEST SUNRISE TRADERS",
    client: "TEST CLIENT A",
    goods: "POLYESTER FABRIC",
    vessel: "TEST VESSEL 701W",
    trucks: [
      {
        containerNumber: "TSTU7000011",
        importRoute: "CHENNAI PORT TO SRICITY TO HYDERABAD",
        importTransporter: "V-UNIT",
        importVehicleNo: "TN 04BH 1001",
        importDriverPhone: "9000000001",
        importPickupDate: "2027-01-07",
      },
    ],
  },
  {
    mbl: "BOOKTEST02",
    eta: "2027-01-09",
    consignee: "TEST BLUE OCEAN IMPEX",
    client: "TEST CLIENT B",
    goods: "MACHINERY PARTS",
    vessel: "TEST VESSEL 701W",
    trucks: [
      {
        containerNumber: "TSTU7000022",
        importRoute: "CHENNAI PORT TO BANGALORE",
        importTransporter: "V-UNIT",
        importVehicleNo: "TN 05AB 1002",
        importDriverName: "TEST SELVAM",
        importPickupDate: "2027-01-11",
      },
    ],
  },
  {
    // The driver is not in the driver master.
    mbl: "BOOKTEST03",
    eta: "2027-01-14",
    consignee: "TEST GREENFIELD FOODS",
    client: "TEST CLIENT A",
    goods: "PALM OIL",
    vessel: "TEST VESSEL 702E",
    trucks: [
      {
        containerNumber: "TSTU7000033",
        importRoute: "CHENNAI PORT TO SRICITY",
        importTransporter: "TEST ZEENATH",
        importVehicleNo: "AP 39TC 1003",
        importDriverName: "TEST OUTSIDE DRIVER",
        importDriverPhone: "9000000099",
        importPickupDate: "2027-01-16",
      },
    ],
  },
  {
    mbl: "BOOKTEST04",
    eta: "2027-01-20",
    consignee: "TEST METRO ELECTRONICS",
    client: "TEST CLIENT C",
    goods: "LED PANELS",
    vessel: "TEST VESSEL 702E",
    trucks: [
      {
        containerNumber: "TSTU7000044",
        importRoute: "CHENNAI PORT TO SRICITY TO HYDERABAD",
        importTransporter: "V-UNIT",
        importVehicleNo: "TN 06CD 1004",
        importDriverPhone: "9000000003",
        importPickupDate: "2027-01-22",
      },
      {
        containerNumber: "TSTU7000055",
        importRoute: "CHENNAI PORT TO SRICITY TO VIJAYAWADA",
        importTransporter: "V-UNIT",
        importVehicleNo: "TN 06CD 1005",
        importDriverPhone: "9000000004",
        importPickupDate: "2027-01-23",
      },
    ],
  },
  {
    // No truck details yet.
    mbl: "BOOKTEST05",
    eta: "2027-02-03",
    consignee: "TEST SUNRISE TRADERS",
    client: "TEST CLIENT B",
    goods: "COTTON YARN",
    vessel: "TEST VESSEL 703W",
    trucks: [{ containerNumber: "TSTU7000066" }],
  },
  {
    mbl: "BOOKTEST06",
    eta: "2027-01-06",
    consignee: "TEST BLUE OCEAN IMPEX",
    client: "TEST CLIENT B",
    goods: "CERAMIC TILES",
    vessel: "TEST VESSEL 701W",
    trucks: [
      {
        containerNumber: "TSTU7000077",
        importRoute: "CHENNAI PORT TO COIMBATORE",
        importTransporter: "V-UNIT",
        importVehicleNo: "TN 07EF 1006",
        importDriverPhone: "9000000005",
        importPickupDate: "2027-01-08",
      },
    ],
    booking: {
      customerFreight: "42000",
      driverAdvance: "8000",
      driverNote: "Paid by UPI",
      otherExpenses: [
        { name: "Toll", amount: "2350" },
        { name: "Loading", amount: "1200" },
      ],
    },
  },
  {
    mbl: "BOOKTEST07",
    eta: "2027-01-12",
    consignee: "TEST GREENFIELD FOODS",
    client: "TEST CLIENT A",
    goods: "FROZEN FOOD",
    vessel: "TEST VESSEL 702E",
    trucks: [
      {
        containerNumber: "TSTU7000088",
        importRoute: "CHENNAI PORT TO SRICITY TO NAGPUR",
        importTransporter: "TEST ZEENATH",
        importVehicleNo: "MH 31GH 1007",
        importDriverName: "TEST SUPPLIER DRIVER",
        importDriverPhone: "9000000098",
        importPickupDate: "2027-01-14",
      },
    ],
    booking: {
      customerFreight: "95000",
      supplierFreight: "78000",
      otherExpenses: [{ name: "Weighment", amount: "500" }],
    },
  },
  {
    // Through Mannur on our own vehicle: V Unit Logistics is the paying customer.
    mbl: "BOOKTEST08",
    eta: "2027-01-24",
    consignee: "TEST METRO ELECTRONICS",
    client: "TEST CLIENT C",
    goods: "AIR CONDITIONERS",
    vessel: "TEST VESSEL 703W",
    trucks: [
      {
        containerNumber: "TSTU7000099",
        importRoute: "CHENNAI PORT TO MANNUR TO HYDERABAD",
        importTransporter: "V-UNIT",
        importVehicleNo: "TN08GH1008",
        importDriverPhone: "9000000001",
        importPickupDate: "2027-01-26",
      },
    ],
  },
  {
    // Through ND on a supplier's vehicle.
    mbl: "BOOKTEST09",
    eta: "2027-01-27",
    consignee: "TEST SUNRISE TRADERS",
    client: "TEST CLIENT A",
    goods: "SOLAR PANELS",
    vessel: "TEST VESSEL 703W",
    trucks: [
      {
        containerNumber: "TSTU7000104",
        importRoute: "CHENNAI PORT TO ND TO BANGALORE",
        importTransporter: "TEST ZEENATH",
        importVehicleNo: "AP 39TC 1009",
        importDriverName: "TEST SUPPLIER DRIVER",
        importDriverPhone: "9000000098",
        importPickupDate: "2027-01-29",
      },
    ],
  },
];

export function missingBookingSamples(records: FreightForward[]) {
  return SAMPLES.filter((sample) => !records.some((item) => item.mbl === sample.mbl));
}

/** Creates the drivers, loans, vehicles and jobs that do not exist yet. */
export async function createBookingTestData(records: FreightForward[], username: string) {
  if (!IS_DEV_DB) throw new Error("Test data can only be created on dev data.");
  const existing = await getDrivers();
  for (const driver of DRIVERS) {
    if (!existing.some((row) => row.phone === driver.phone)) await createDriver(driver);
  }
  for (const driver of await getDrivers()) {
    const amount = LOANS[driver.phone];
    if (!amount || driver.loans?.length) continue;
    await addDriverLoan(driver.id!, { amount, date: localDay(), note: "Test loan", addedBy: username });
  }
  const vehicles = await getVehicles();
  for (const vehicle of VEHICLES) {
    if (!findVehicle(vehicles, vehicle.vehicleNo)) await createVehicle(vehicle);
  }
  const lookups = {
    drivers: await getDrivers(),
    vehicles: await getVehicles(),
    customers: (await getKyc()).map((row) => row.companyName.trim()),
  };

  for (const sample of missingBookingSamples(records)) {
    const containers = sample.trucks.map((truck) => ({
      containerNumber: truck.containerNumber ?? "",
      containerSize: "40",
      containerType: "HC",
    }));
    const { id } = await createImportLinerJob(
      {
        isBookingTest: true,
        consignmentName: sample.consignee,
        clientName: sample.client,
        descriptionOfGoods: sample.goods,
        vesselName: sample.vessel,
        mbl: sample.mbl,
        hbl: "",
        containerNumber: containers[0].containerNumber,
        containers,
        shipmentMode: "sea",
        loadType: "fcl",
        eta: sample.eta,
        status: "in_process",
      } as FreightForwardFormData,
      username,
      { allowDuplicateMbl: true }
    );
    // Transport opens only after Z type BE.
    await updateDoc(doc(db, col("freightForward"), id), {
      importBoeInCompleted: true,
      updatedAt: serverTimestamp(),
    });
    await saveImportTransportDraft(id, sample.trucks, username);
    if (!sample.booking) continue;
    const job = (await getFreightForwardById(id)) as FreightForward;
    await saveImportBooking(
      id,
      { index: 0, containerNumber: containers[0].containerNumber },
      { ...getBookingForm(job, 0, lookups), ...sample.booking },
      username,
      false
    );
  }
}
