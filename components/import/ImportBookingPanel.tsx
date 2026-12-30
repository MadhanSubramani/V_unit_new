"use client";

import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import AddSupplierVehicle from "@/components/import/AddSupplierVehicle";
import ConfigTypeahead from "@/components/import/ConfigTypeahead";
import ImportAuditLine from "@/components/import/ImportAuditLine";
import ImportJobSummary from "@/components/import/ImportJobSummary";
import AmountInput from "@/components/shared/AmountInput";
import { FormSection, PRIMARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import { Spinner } from "@/components/shared/Loader";
import ViewSwitch from "@/components/shared/ViewSwitch";
import { saveImportBooking } from "@/lib/freightForward/freightForward";
import {
  bookingFromForm,
  findVehicle,
  formatRupees,
  getBookingBreakup,
  getBookingForm,
  getTruckBookings,
  getOwnCompanyCustomer,
  isSameDriver,
  OWN_COMPANY_CUSTOMERS,
  validateBookingForm,
  type BookingForm,
  type BookingLookups,
  type ImportBookingRow,
} from "@/lib/import/bookingWorkflow";
import { getImportTruckDetails } from "@/lib/import/transportWorkflow";
import { normalizeMobile } from "@/lib/mobile";
import type { Driver } from "@/types/driver";
import type { FreightForward } from "@/types/freightForward";
import type { Vehicle } from "@/types/vehicle";

/** Driver as offered in the name field. */
const driverLabel = (driver: Driver) => `${driver.name} · ${driver.phone || "No number"}`;
const vehicleLabel = (vehicle: Vehicle) =>
  `${vehicle.vehicleNo} · ${vehicle.supplierName || "Our vehicle"}`;

/** Booking form of one container of a job. */
export default function ImportBookingPanel({
  item,
  lookups,
  username,
  busy,
  canAct,
  onBusy,
  onSaved,
  onVehicleAdded,
}: {
  item: ImportBookingRow;
  lookups: BookingLookups;
  username: string;
  busy: boolean;
  canAct: boolean;
  onBusy: (id: string | null) => void;
  /** Gets the whole job, with all its bookings. */
  onSaved: (job: FreightForward, message: string) => void;
  /** Reads the lookups again. */
  onVehicleAdded: () => Promise<void>;
}) {
  const { drivers, vehicles, customers } = lookups;
  const { job, truckIndex } = item;
  const truck = getImportTruckDetails(job)[truckIndex];
  const saved = getTruckBookings(job)[truckIndex];
  // Until something is changed here the form follows the saved job.
  const [draft, setDraft] = useState<BookingForm | null>(null);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");

  const form = draft ?? getBookingForm(job, truckIndex, lookups);
  const errors = checked ? validateBookingForm(form) : {};
  const locked = busy || !canAct;
  const ownCustomer = getOwnCompanyCustomer(truck?.importRoute);
  const payingHint =
    ownCustomer && form.payingCustomer !== ownCustomer
      ? `For this route, ${ownCustomer} should pay.`
      : undefined;
  const breakup = getBookingBreakup(bookingFromForm(form));

  const update = (patch: Partial<BookingForm>) => setDraft({ ...form, ...patch });

  const save = async () => {
    if (!job.id) return;
    setError("");
    if (Object.keys(validateBookingForm(form)).length) {
      setChecked(true);
      setError("Please correct the fields marked in red.");
      return;
    }
    onBusy(item.rowKey);
    try {
      const updated = await saveImportBooking(
        job.id,
        { index: truckIndex, containerNumber: truck.containerNumber ?? "" },
        form,
        username,
        Boolean(saved)
      );
      setDraft(null);
      setChecked(false);
      onSaved(updated, saved ? "Booking updated" : "Booking created");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the booking.");
    } finally {
      onBusy(null);
    }
  };

  const inputClass = (field: keyof BookingForm) =>
    `w-full rounded-lg border bg-white px-3 py-2 text-xs text-zinc-900 outline-none focus:border-primary disabled:bg-zinc-50 disabled:text-zinc-500 ${
      errors[field] ? "border-red-400" : "border-zinc-300"
    }`;

  const textField = (
    field: "supplierName" | "material" | "pickupAddress" | "dropAddress" | "driverNote",
    label: string,
    required = false
  ) => (
    <Field label={label} required={required} error={errors[field]}>
      <input
        value={form[field]}
        onChange={(event) => update({ [field]: event.target.value })}
        className={inputClass(field)}
      />
    </Field>
  );

  const amountField = (
    field: "driverAdvance" | "customerFreight" | "supplierFreight",
    label: string,
    required = false
  ) => (
    <Field label={label} required={required} error={errors[field]}>
      <AmountInput
        value={form[field]}
        className={inputClass(field)}
        onChange={(value) => update({ [field]: value })}
      />
    </Field>
  );

  const customerField = (field: "payingCustomer" | "consignee", label: string, hint?: string) => {
    // The job's own consignee is offered even when KYC spells it differently.
    const names = field === "payingCustomer" ? [...OWN_COMPANY_CUSTOMERS, ...customers] : customers;
    const missing = form[field] && !names.includes(form[field]);
    return (
      <Field label={label} required error={errors[field]} hint={hint}>
        <select
          value={form[field]}
          onChange={(event) => update({ [field]: event.target.value })}
          className={inputClass(field)}
        >
          <option value="">Select</option>
          {missing ? <option value={form[field]}>{form[field]}</option> : null}
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </Field>
    );
  };

  /** Id of the driver in the master; "" for anyone else. */
  const masterId = (name: string, phone: string) =>
    drivers.find((driver) => isSameDriver(driver, name, phone))?.id ?? "";

  const changeDriverName = (value: string) => {
    const picked = drivers.find((driver) => driverLabel(driver) === value);
    if (picked) {
      update({ driverId: picked.id ?? "", driverName: picked.name, driverPhone: picked.phone });
      return;
    }
    // Another name must not keep the number of the master driver it replaces.
    const replaced = drivers.find((driver) => driver.id === form.driverId);
    const driverPhone = replaced?.phone ? "" : form.driverPhone;
    update({ driverName: value, driverPhone, driverId: masterId(value, driverPhone) });
  };

  const masterVehicle = findVehicle(vehicles, form.vehicleNo);
  // The master settles whose vehicle it is. A booking saved before the master said
  // otherwise can still be changed.
  const settled =
    masterVehicle !== undefined &&
    masterVehicle.supplierName === (form.supplierVehicle ? form.supplierName.trim().toUpperCase() : "");

  const changeVehicle = (value: string) => {
    const picked = vehicles.find((vehicle) => vehicleLabel(vehicle) === value);
    const vehicle = picked ?? findVehicle(vehicles, value);
    update({
      vehicleNo: picked?.vehicleNo ?? value.toUpperCase(),
      ...(vehicle
        ? {
            supplierVehicle: Boolean(vehicle.supplierName),
            supplierName: vehicle.supplierName,
            driverId: masterId(form.driverName, form.driverPhone),
          }
        : {}),
    });
  };

  return (
    <div className="space-y-4">
      <ImportJobSummary item={item} className="rounded-2xl border !border-zinc-200" />

      <fieldset disabled={locked} className="min-w-0 space-y-4">
        <FormSection
          step={1}
          title="Trip details"
          description="Filled in from the job and its truck details in Transport."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {customerField("payingCustomer", "Paying customer", payingHint)}
            {customerField("consignee", "Consignee")}
            <Field label="Pickup date" required error={errors.pickupDate}>
              <input
                type="date"
                value={form.pickupDate}
                onChange={(event) => update({ pickupDate: event.target.value })}
                className={inputClass("pickupDate")}
              />
            </Field>
            <Field
              label="Vehicle no"
              required
              error={errors.vehicleNo}
              hint={
                form.vehicleNo.trim() && !masterVehicle && !form.supplierVehicle
                  ? "Not in the vehicle master. Check whose vehicle it is."
                  : undefined
              }
            >
              <ConfigTypeahead
                value={form.vehicleNo}
                options={vehicles.map(vehicleLabel)}
                listAll
                placeholder="Select or type a number"
                onChange={changeVehicle}
                className={inputClass("vehicleNo")}
              />
            </Field>
            <div className="space-y-1.5 text-xs">
              <span className="block font-medium text-zinc-700">Vehicle of</span>
              {settled ? (
                <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-zinc-900">
                  {masterVehicle.supplierName
                    ? `Supplier: ${masterVehicle.supplierName}`
                    : "Our vehicle"}
                </p>
              ) : (
                <ViewSwitch
                  label="Vehicle of"
                  value={form.supplierVehicle ? "supplier" : "own"}
                  onChange={(value) =>
                    update({
                      supplierVehicle: value === "supplier",
                      driverId: masterId(form.driverName, form.driverPhone),
                    })
                  }
                  options={[
                    { value: "own", label: "Our vehicle" },
                    { value: "supplier", label: "Supplier" },
                  ]}
                />
              )}
            </div>
            {form.supplierVehicle && !settled ? (
              textField("supplierName", "Supplier name", true)
            ) : (
              <span className="hidden sm:block" />
            )}
            {canAct && form.supplierVehicle && form.vehicleNo.trim() && !masterVehicle ? (
              <AddSupplierVehicle
                vehicleNo={form.vehicleNo.trim()}
                supplierName={form.supplierName}
                vehicles={vehicles}
                onAdded={onVehicleAdded}
              />
            ) : null}
            <Field
              label="Driver name"
              required={!form.supplierVehicle}
              error={errors.driverName}
              hint={
                form.driverName.trim() && !form.driverId && !form.supplierVehicle
                  ? "Not in the driver master. Saved with this booking only."
                  : undefined
              }
            >
              <ConfigTypeahead
                value={form.driverName}
                options={drivers.map(driverLabel)}
                listAll
                placeholder="Select or type a name"
                onChange={changeDriverName}
                className={inputClass("driverName")}
              />
            </Field>
            <Field
              label="Driver number"
              required={!form.driverId || form.supplierVehicle}
              error={errors.driverPhone}
            >
              <input
                value={form.driverPhone}
                inputMode="tel"
                placeholder="10 digits"
                onChange={(event) => {
                  const typed = event.target.value;
                  // A pasted "+91 98765 43210" becomes its 10 digits.
                  const driverPhone =
                    normalizeMobile(typed)?.slice(-10) ?? typed.replace(/\D/g, "").slice(0, 10);
                  update({ driverPhone, driverId: masterId(form.driverName, driverPhone) });
                }}
                className={inputClass("driverPhone")}
              />
            </Field>
            <div className="sm:col-span-2">{textField("material", "Material")}</div>
            {textField("pickupAddress", "Pickup address", true)}
            {textField("dropAddress", "Drop address", true)}
          </div>
          {truck?.importRoute ? (
            <p className="text-[12px] text-zinc-500">
              Route in Transport: <span className="font-medium text-zinc-700">{truck.importRoute}</span>
            </p>
          ) : null}
        </FormSection>

        <FormSection step={2} title="Driver payment">
          {form.supplierVehicle ? (
            <p className="text-[12px] text-zinc-500">
              Not needed: the driver of a supplier vehicle is paid by the supplier.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {amountField("driverAdvance", "Advance amount")}
              {textField("driverNote", "Note")}
            </div>
          )}
        </FormSection>

        <FormSection
          step={3}
          title="Other expenses"
          action={
            <button
              type="button"
              onClick={() =>
                update({ otherExpenses: [...form.otherExpenses, { name: "", amount: "" }] })
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-[12px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              <Plus size={13} />
              Add expense
            </button>
          }
        >
          {form.otherExpenses.length === 0 ? (
            <p className="text-[12px] text-zinc-500">No other expenses added.</p>
          ) : null}
          {form.otherExpenses.map((row, position) => {
            const change = (patch: Partial<typeof row>) =>
              update({
                otherExpenses: form.otherExpenses.map((entry, at) =>
                  at === position ? { ...entry, ...patch } : entry
                ),
              });
            return (
              <div key={position} className="flex items-center gap-2">
                <input
                  value={row.name}
                  placeholder="Expense name"
                  aria-label={`Expense ${position + 1} name`}
                  onChange={(event) => change({ name: event.target.value })}
                  className={`${inputClass("otherExpenses")} min-w-0 flex-1`}
                />
                <span className="w-36 shrink-0">
                  <AmountInput
                    value={row.amount}
                    label={`Expense ${position + 1} amount`}
                    className={inputClass("otherExpenses")}
                    onChange={(amount) => change({ amount })}
                  />
                </span>
                <button
                  type="button"
                  aria-label={`Remove expense ${position + 1}`}
                  onClick={() =>
                    update({ otherExpenses: form.otherExpenses.filter((_, at) => at !== position) })
                  }
                  className="shrink-0 rounded-lg p-2 text-red-500 hover:bg-red-50"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
          {errors.otherExpenses ? (
            <p className="text-[12px] text-red-500">{errors.otherExpenses}</p>
          ) : null}
        </FormSection>

        <FormSection
          step={4}
          title="Billing"
          description={
            form.supplierVehicle
              ? "The vehicle is not ours, so the supplier's freight is entered too."
              : undefined
          }
        >
          <div className={`grid gap-3 ${form.supplierVehicle ? "sm:grid-cols-2" : ""}`}>
            <BillingCard title="Customer billing" party={form.payingCustomer}>
              {amountField("customerFreight", "Freight amount", true)}
            </BillingCard>
            {form.supplierVehicle ? (
              <BillingCard title="Supplier billing" party={form.supplierName}>
                {amountField("supplierFreight", "Freight amount", true)}
              </BillingCard>
            ) : null}
          </div>

          <dl className="space-y-2 rounded-xl bg-zinc-50 p-4 text-xs">
            <BreakupRow label="Customer freight amount" value={formatRupees(breakup.customer)} />
            {form.supplierVehicle ? (
              <BreakupRow label="Supplier freight amount" value={`− ${formatRupees(breakup.supplier)}`} />
            ) : (
              <BreakupRow label="Driver expenses" value={`− ${formatRupees(breakup.driver)}`} />
            )}
            <BreakupRow label="Other expenses" value={`− ${formatRupees(breakup.other)}`} />
            <div className="flex justify-between gap-3 border-t border-zinc-200 pt-2 text-sm font-bold">
              <dt className="text-zinc-900">Balance</dt>
              <dd className={`tabular-nums ${breakup.balance < 0 ? "text-[#b42318]" : "text-zinc-900"}`}>
                {formatRupees(breakup.balance)}
              </dd>
            </div>
          </dl>
        </FormSection>
      </fieldset>

      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {saved ? <ImportAuditLine audit={saved.createdAudit} byLabel="Created by" /> : null}
          {saved?.updatedAudit ? <ImportAuditLine audit={saved.updatedAudit} /> : null}
        </div>
        {canAct ? (
          <button
            type="button"
            disabled={locked || (Boolean(saved) && !draft)}
            onClick={() => void save()}
            className={PRIMARY_BUTTON_CLASS}
          >
            {busy ? <Spinner size={14} /> : null}
            {saved ? "Save changes" : "Create booking"}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Field({
  label,
  required = false,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5 text-xs">
      <span className="font-medium text-zinc-700">
        {label} {required ? <span className="text-red-500">*</span> : null}
      </span>
      {children}
      {error ? <span className="block text-[12px] text-red-500">{error}</span> : null}
      {!error && hint ? <span className="block text-[12px] text-amber-700">{hint}</span> : null}
    </label>
  );
}

function BillingCard({
  title,
  party,
  children,
}: {
  title: string;
  party?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-zinc-200 p-3">
      <div>
        <p className="text-xs font-semibold text-zinc-900">{title}</p>
        <p className="mt-0.5 truncate text-[12px] text-zinc-500">{party || "—"}</p>
      </div>
      {children}
    </div>
  );
}

function BreakupRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-medium tabular-nums text-zinc-900">{value}</dd>
    </div>
  );
}
