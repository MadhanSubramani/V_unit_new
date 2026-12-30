"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import MasterRowActions, { MASTER_INPUT_CLASS } from "@/components/import/MasterRowActions";
import { SECONDARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { ProgressBar, Spinner, TableSkeleton } from "@/components/shared/Loader";
import {
  EMPTY_VEHICLE_FORM,
  readVehicleForm,
  type VehicleForm as Form,
} from "@/lib/vehicles/vehicleForm";
import {
  addOurVehicles,
  createVehicle,
  deleteVehicle,
  getVehicles,
  pendingOurVehicles,
  updateVehicle,
} from "@/lib/vehicles/vehicles";
import type { Vehicle } from "@/types/vehicle";

/** Masters tab of Bookings: tells whose vehicle a trip runs on. */
export default function VehicleMaster({ canEdit }: { canEdit: boolean }) {
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  const [added, setAdded] = useState<Form>(EMPTY_VEHICLE_FORM);
  const [edited, setEdited] = useState<(Form & { id: string }) | null>(null);
  const [removing, setRemoving] = useState<Vehicle | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = () =>
    getVehicles()
      .then(setVehicles)
      .catch(() => {
        setVehicles((current) => current ?? []);
        setError("Unable to load the vehicles. Please reload the page.");
      });
  useEffect(() => {
    void load();
  }, []);

  const save = async (form: Form, id?: string) => {
    const data = readVehicleForm(form, vehicles ?? [], id);
    if (typeof data === "string") {
      setError(data);
      return;
    }
    setError("");
    setSaving(true);
    try {
      if (id) await updateVehicle(id, data);
      else await createVehicle(data);
      if (id) setEdited(null);
      else setAdded(EMPTY_VEHICLE_FORM);
      await load();
    } catch {
      setError("Unable to save the vehicle. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const pending = pendingOurVehicles(vehicles ?? []);
  const addOurs = async () => {
    setError("");
    setSaving(true);
    try {
      await addOurVehicles();
      await load();
    } catch {
      setError("Unable to add our vehicles. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const fields = (form: Form, onChange: (patch: Partial<Form>) => void) => ({
    vehicleNo: (
      <input
        value={form.vehicleNo}
        onChange={(event) => onChange({ vehicleNo: event.target.value.toUpperCase() })}
        placeholder="Vehicle no"
        aria-label="Vehicle no"
        className={MASTER_INPUT_CLASS}
      />
    ),
    vehicleType: (
      <input
        value={form.vehicleType}
        onChange={(event) => onChange({ vehicleType: event.target.value })}
        placeholder="Type, e.g. Trailer"
        aria-label="Type, e.g. Trailer"
        className={MASTER_INPUT_CLASS}
      />
    ),
    year: (
      <input
        value={form.year}
        inputMode="numeric"
        maxLength={4}
        onChange={(event) => onChange({ year: event.target.value })}
        placeholder="Year"
        aria-label="Year"
        className={MASTER_INPUT_CLASS}
      />
    ),
    make: (
      <input
        value={form.make}
        onChange={(event) => onChange({ make: event.target.value })}
        placeholder="Make"
        aria-label="Make"
        className={MASTER_INPUT_CLASS}
      />
    ),
    owner: (
      <select
        value={form.supplier ? "supplier" : "own"}
        onChange={(event) => onChange({ supplier: event.target.value === "supplier" })}
        aria-label="Vehicle of"
        className={MASTER_INPUT_CLASS}
      >
        <option value="own">Our vehicle</option>
        <option value="supplier">Supplier vehicle</option>
      </select>
    ),
    supplierName: (
      <input
        value={form.supplier ? form.supplierName : ""}
        disabled={!form.supplier}
        onChange={(event) => onChange({ supplierName: event.target.value })}
        placeholder={form.supplier ? "Supplier name" : "—"}
        aria-label="Supplier name"
        className={MASTER_INPUT_CLASS}
      />
    ),
    supplierPhone: (
      <input
        value={form.supplier ? form.supplierPhone : ""}
        disabled={!form.supplier}
        inputMode="tel"
        onChange={(event) => onChange({ supplierPhone: event.target.value })}
        placeholder={form.supplier ? "Supplier number (optional)" : "—"}
        aria-label="Supplier number"
        className={MASTER_INPUT_CLASS}
      />
    ),
  });

  const adding = fields(added, (patch) => setAdded({ ...added, ...patch }));
  const editing = edited && fields(edited, (patch) => setEdited({ ...edited, ...patch }));

  return (
    <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-zinc-900">Vehicle master</h3>
          <p className="mt-1 text-[12px] text-zinc-500">
            Bookings on a supplier vehicle have no driver payment.
          </p>
        </div>
        {canEdit && vehicles && pending.length ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void addOurs()}
            className={SECONDARY_BUTTON_CLASS}
          >
            {pending.every((entry) => entry.existing)
              ? "Fill in details of our vehicles"
              : "Add our vehicles"}{" "}
            ({pending.length})
          </button>
        ) : null}
      </div>

      {canEdit ? (
        <form
          className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save(added);
          }}
        >
          {adding.vehicleNo}
          {adding.vehicleType}
          {adding.year}
          {adding.make}
          {adding.owner}
          {adding.supplierName}
          {adding.supplierPhone}
          <button
            type="submit"
            disabled={saving || !vehicles}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            {saving && !edited ? <Spinner size={14} /> : <Plus size={14} />}
            Add vehicle
          </button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1.5 text-[12px] text-red-500">
          {error}
        </p>
      ) : null}

      <div className="relative mt-4 overflow-x-auto rounded-xl border border-zinc-200">
        <ProgressBar active={saving} />
        <table className="w-full min-w-[1080px] text-xs">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-[12px] text-zinc-500">
              <th className="px-4 py-2.5 font-semibold">Vehicle no</th>
              <th className="px-4 py-2.5 font-semibold">Type</th>
              <th className="w-24 px-4 py-2.5 font-semibold">Year</th>
              <th className="px-4 py-2.5 font-semibold">Make</th>
              <th className="px-4 py-2.5 font-semibold">Vehicle of</th>
              <th className="px-4 py-2.5 font-semibold">Supplier name</th>
              <th className="px-4 py-2.5 font-semibold">Supplier number</th>
              <th className="px-4 py-2.5 text-center font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {!vehicles ? (
              <TableSkeleton columns={8} rows={5} />
            ) : vehicles.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-zinc-400">
                  No vehicles added yet.
                </td>
              </tr>
            ) : (
              vehicles.map((vehicle) => {
                const row = edited?.id === vehicle.id ? editing : null;
                return (
                  <tr key={vehicle.id} className="border-b border-zinc-100 text-zinc-700 hover:bg-zinc-50">
                    <td className="px-4 py-2.5 font-medium">{row ? row.vehicleNo : vehicle.vehicleNo}</td>
                    <td className="px-4 py-2.5">{row ? row.vehicleType : vehicle.vehicleType || "—"}</td>
                    <td className="px-4 py-2.5 tabular-nums">{row ? row.year : vehicle.year || "—"}</td>
                    <td className="px-4 py-2.5">{row ? row.make : vehicle.make || "—"}</td>
                    <td className="px-4 py-2.5">
                      {row ? row.owner : vehicle.supplierName ? "Supplier vehicle" : "Our vehicle"}
                    </td>
                    <td className="px-4 py-2.5">{row ? row.supplierName : vehicle.supplierName || "—"}</td>
                    <td className="px-4 py-2.5 tabular-nums">
                      {row ? row.supplierPhone : vehicle.supplierPhone || "—"}
                    </td>
                    <MasterRowActions
                      canEdit={canEdit}
                      editing={Boolean(row)}
                      saving={saving}
                      onSave={() => edited && void save(edited, vehicle.id)}
                      onCancel={() => {
                        setEdited(null);
                        setError("");
                      }}
                      onEdit={() => {
                        setError("");
                        setEdited({
                          id: vehicle.id!,
                          vehicleNo: vehicle.vehicleNo,
                          vehicleType: vehicle.vehicleType ?? "",
                          year: vehicle.year ?? "",
                          make: vehicle.make ?? "",
                          supplier: Boolean(vehicle.supplierName),
                          supplierName: vehicle.supplierName,
                          supplierPhone: vehicle.supplierPhone,
                        });
                      }}
                      onDelete={() => setRemoving(vehicle)}
                    />
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={!!removing}
        title="Delete vehicle"
        message={`Delete ${removing?.vehicleNo ?? "this vehicle"}? Bookings already created keep its number and supplier.`}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          await deleteVehicle(removing!.id!);
          setRemoving(null);
          await load();
        }}
      />
    </div>
  );
}
