"use client";

import { Fragment, useEffect, useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import DriverLoanPanel from "@/components/import/DriverLoanPanel";
import MasterRowActions, { MASTER_INPUT_CLASS } from "@/components/import/MasterRowActions";
import AmountInput from "@/components/shared/AmountInput";
import { SECONDARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { ProgressBar, Spinner, TableSkeleton } from "@/components/shared/Loader";
import { getDriverLoan } from "@/lib/drivers/driverLoan";
import {
  addOurDrivers,
  createDriver,
  deleteDriver,
  getDrivers,
  pendingOurDrivers,
  updateDriver,
  type DriverDetails,
} from "@/lib/drivers/drivers";
import { formatRupees, isAmount, squeeze } from "@/lib/import/bookingWorkflow";
import { parseImportSessionUser } from "@/lib/import/permissions";
import { normalizeMobile } from "@/lib/mobile";
import type { Driver } from "@/types/driver";

type Form = { name: string; phone: string; salary: string };
const EMPTY: Form = { name: "", phone: "", salary: "" };

/** Driver to save, or the message that says what to correct. */
function readForm(form: Form, drivers: Driver[], id?: string): DriverDetails | string {
  const name = form.name.trim().replace(/\s+/g, " ").toUpperCase();
  const phone = form.phone.trim() ? normalizeMobile(form.phone)?.slice(-10) : "";
  if (!name) return "Driver name is required.";
  if (phone === undefined) return "Enter a valid 10 digit phone number.";
  if (!isAmount(form.salary)) return "Enter a valid salary per month.";
  const others = drivers.filter((driver) => driver.id !== id);
  const samePhone = phone && others.find((driver) => driver.phone === phone);
  if (samePhone) return `${samePhone.name} already has this phone number.`;
  // Only the number tells two drivers with the same name apart.
  if (others.some((driver) => squeeze(driver.name) === squeeze(name) && (!phone || !driver.phone))) {
    return `${name} is already in the driver master. Add the phone number of both, or use another name.`;
  }
  return { name, phone, monthlySalary: Number(form.salary) };
}

/** Masters tab of Bookings: the drivers, with their salary and loans. */
export default function DriverMaster({ canEdit }: { canEdit: boolean }) {
  const [drivers, setDrivers] = useState<Driver[] | null>(null);
  const [added, setAdded] = useState<Form>(EMPTY);
  const [edited, setEdited] = useState<(Form & { id: string }) | null>(null);
  const [loanId, setLoanId] = useState<string | null>(null);
  const [username] = useState(() => parseImportSessionUser()?.username ?? "Unknown");
  const [removing, setRemoving] = useState<Driver | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = () =>
    getDrivers()
      .then(setDrivers)
      .catch(() => {
        setDrivers((current) => current ?? []);
        setError("Unable to load the drivers. Please reload the page.");
      });
  useEffect(() => {
    void load();
  }, []);

  const save = async (form: Form, id?: string) => {
    const data = readForm(form, drivers ?? [], id);
    if (typeof data === "string") {
      setError(data);
      return;
    }
    setError("");
    setSaving(true);
    try {
      if (id) await updateDriver(id, data);
      else await createDriver(data);
      if (id) setEdited(null);
      else setAdded(EMPTY);
      await load();
    } catch {
      setError("Unable to save the driver. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const pending = pendingOurDrivers(drivers ?? []);
  const addOurs = async () => {
    setError("");
    setSaving(true);
    try {
      await addOurDrivers();
      await load();
    } catch {
      setError("Unable to add our drivers. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const fields = (form: Form, onChange: (patch: Partial<Form>) => void) => ({
    name: (
      <input
        value={form.name}
        onChange={(event) => onChange({ name: event.target.value })}
        placeholder="Driver name"
        aria-label="Driver name"
        className={MASTER_INPUT_CLASS}
      />
    ),
    phone: (
      <input
        value={form.phone}
        inputMode="tel"
        onChange={(event) => onChange({ phone: event.target.value })}
        placeholder="Phone number (optional)"
        aria-label="Phone number"
        className={MASTER_INPUT_CLASS}
      />
    ),
    salary: (
      <AmountInput
        value={form.salary}
        label="Salary per month"
        placeholder="Salary per month"
        onChange={(salary) => onChange({ salary })}
        className={MASTER_INPUT_CLASS}
      />
    ),
  });

  const adding = fields(added, (patch) => setAdded({ ...added, ...patch }));
  const editing = edited && fields(edited, (patch) => setEdited({ ...edited, ...patch }));

  return (
    <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-base font-bold text-zinc-900">Driver master</h3>
        {canEdit && drivers && pending.length ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void addOurs()}
            className={SECONDARY_BUTTON_CLASS}
          >
            Add our drivers ({pending.length})
          </button>
        ) : null}
      </div>

      {canEdit ? (
        <form
          className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            void save(added);
          }}
        >
          {adding.name}
          {adding.phone}
          {adding.salary}
          <button
            type="submit"
            disabled={saving || !drivers}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            {saving && !edited ? <Spinner size={14} /> : <Plus size={14} />}
            Add driver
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
        <table className="w-full min-w-[680px] text-xs">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-[12px] text-zinc-500">
              <th className="px-4 py-2.5 font-semibold">Driver name</th>
              <th className="px-4 py-2.5 font-semibold">Phone number</th>
              <th className="px-4 py-2.5 font-semibold">Salary per month</th>
              <th className="px-4 py-2.5 font-semibold">Loan left</th>
              <th className="px-4 py-2.5 text-center font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {!drivers ? (
              <TableSkeleton columns={5} rows={5} />
            ) : drivers.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-zinc-400">
                  No drivers added yet.
                </td>
              </tr>
            ) : (
              drivers.map((driver) => {
                const row = edited?.id === driver.id ? editing : null;
                const { given, left } = getDriverLoan(driver);
                const loanOpen = loanId === driver.id;
                return (
                  <Fragment key={driver.id}>
                    <tr className="border-b border-zinc-100 text-zinc-700 hover:bg-zinc-50">
                      <td className="px-4 py-2.5 font-medium">{row ? row.name : driver.name}</td>
                      <td className="px-4 py-2.5 tabular-nums">{row ? row.phone : driver.phone || "—"}</td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {row ? row.salary : formatRupees(driver.monthlySalary)}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">
                        {given ? formatRupees(left) : "—"}
                      </td>
                      <MasterRowActions
                        canEdit={canEdit}
                        editing={Boolean(row)}
                        saving={saving}
                        onSave={() => edited && void save(edited, driver.id)}
                        onCancel={() => {
                          setEdited(null);
                          setError("");
                        }}
                        onEdit={() => {
                          setError("");
                          setEdited({
                            id: driver.id!,
                            name: driver.name,
                            phone: driver.phone,
                            salary: String(driver.monthlySalary),
                          });
                        }}
                        onDelete={() => setRemoving(driver)}
                      >
                        <button
                          type="button"
                          aria-expanded={loanOpen}
                          onClick={() => setLoanId(loanOpen ? null : driver.id!)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-primary hover:bg-primary-light"
                        >
                          <HandCoins size={14} />
                          Loan
                        </button>
                      </MasterRowActions>
                    </tr>
                    {loanOpen ? (
                      <tr className="border-b border-zinc-100 bg-zinc-50 text-zinc-700">
                        <td colSpan={5} className="p-3">
                          <DriverLoanPanel
                            driver={driver}
                            canEdit={canEdit}
                            username={username}
                            onChanged={load}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={!!removing}
        title="Delete driver"
        message={`Delete ${removing?.name ?? "this driver"}? Bookings already created keep the name. The salary months and loans of the driver are deleted too.${
          removing && getDriverLoan(removing).left > 0
            ? ` ${formatRupees(getDriverLoan(removing).left)} of the loan is still left.`
            : ""
        }`}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          await deleteDriver(removing!.id!);
          setRemoving(null);
          await load();
        }}
      />
    </div>
  );
}
