"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Spinner } from "@/components/shared/Loader";
import { EMPTY_VEHICLE_FORM, readVehicleForm } from "@/lib/vehicles/vehicleForm";
import { createVehicle } from "@/lib/vehicles/vehicles";
import type { Vehicle } from "@/types/vehicle";

/** Offers to put the supplier vehicle of a booking into the vehicle master. */
export default function AddSupplierVehicle({
  vehicleNo,
  supplierName,
  vehicles,
  onAdded,
}: {
  vehicleNo: string;
  supplierName: string;
  vehicles: Vehicle[];
  onAdded: () => Promise<void>;
}) {
  const [supplierPhone, setSupplierPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const add = async () => {
    const vehicle = readVehicleForm(
      { ...EMPTY_VEHICLE_FORM, vehicleNo, supplier: true, supplierName, supplierPhone },
      vehicles
    );
    if (typeof vehicle === "string") {
      setError(vehicle);
      return;
    }
    setError("");
    setSaving(true);
    try {
      await createVehicle(vehicle);
      await onAdded();
    } catch {
      setError("Unable to add the vehicle. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs sm:col-span-2">
      <p className="text-zinc-700">
        <span className="font-semibold">{vehicleNo}</span> is not in the vehicle master. Add it to
        have its supplier filled in next time, or go on without adding it.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          value={supplierPhone}
          inputMode="tel"
          placeholder="Supplier number (optional)"
          aria-label="Supplier number"
          onChange={(event) => setSupplierPhone(event.target.value)}
          className="w-52 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-zinc-900 outline-none focus:border-primary"
        />
        <button
          type="button"
          disabled={saving}
          onClick={() => void add()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 font-semibold text-primary hover:bg-primary-light disabled:opacity-50"
        >
          {saving ? <Spinner size={13} /> : <Plus size={13} />}
          Add to vehicle master
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-[12px] text-red-500">
          {error}
        </p>
      ) : null}
    </div>
  );
}
