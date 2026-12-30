import { findVehicle } from "@/lib/import/bookingWorkflow";
import { normalizeMobile } from "@/lib/mobile";
import type { Vehicle } from "@/types/vehicle";

export type VehicleForm = {
  vehicleNo: string;
  vehicleType: string;
  year: string;
  make: string;
  supplier: boolean;
  supplierName: string;
  supplierPhone: string;
};

export const EMPTY_VEHICLE_FORM: VehicleForm = {
  vehicleNo: "",
  vehicleType: "",
  year: "",
  make: "",
  supplier: false,
  supplierName: "",
  supplierPhone: "",
};

const squeeze = (value: string) => value.trim().replace(/\s+/g, " ");
const tidy = (value: string) => squeeze(value).toUpperCase();

/** Vehicle to save, or the message that says what to correct. `id` is the row being edited. */
export function readVehicleForm(
  form: VehicleForm,
  vehicles: Vehicle[],
  id?: string
): Omit<Vehicle, "id"> | string {
  const vehicleNo = tidy(form.vehicleNo);
  if (!/[A-Z0-9]/.test(vehicleNo)) return "Vehicle number is required.";
  if (findVehicle(vehicles.filter((vehicle) => vehicle.id !== id), vehicleNo)) {
    return `${vehicleNo} is already in the vehicle master.`;
  }
  const year = form.year.trim();
  if (year && !/^(19|20)\d{2}$/.test(year)) return "Enter the year with 4 digits, like 2019.";
  const vehicle = {
    vehicleNo,
    vehicleType: squeeze(form.vehicleType),
    year,
    make: squeeze(form.make),
  };
  if (!form.supplier) return { ...vehicle, supplierName: "", supplierPhone: "" };
  const supplierName = tidy(form.supplierName);
  if (!supplierName) return "Supplier name is required for a supplier vehicle.";
  const supplierPhone = normalizeMobile(form.supplierPhone)?.slice(-10) ?? "";
  if (form.supplierPhone.trim() && !supplierPhone) return "Enter a valid 10 digit supplier number.";
  return { ...vehicle, supplierName, supplierPhone };
}
