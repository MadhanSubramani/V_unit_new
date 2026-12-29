"use client";

import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { MessageCircle, Plus, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { PRIMARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import { BusyLabel, Spinner } from "@/components/shared/Loader";
import { functions } from "@/lib/firebase";
import { AUTH_ENV } from "@/lib/firebaseEnv";
import { formatMobile, normalizeMobile } from "@/lib/mobile";

type SenderList = {
  numbers: string[];
  updatedBy: string;
  max: number;
  /** False on the site whose data WhatsApp messages do not update. */
  inUse: boolean;
};

/** Reads the list, or replaces it when `numbers` is given. */
async function callSenders(numbers?: string[]) {
  const call = httpsCallable<unknown, SenderList>(functions, "adminWhatsappSenders");
  return (await call({ env: AUTH_ENV, ...(numbers ? { numbers } : {}) })).data;
}

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Something went wrong. Please try again.";

/** Admin: mobiles whose WhatsApp truck messages update Transport. */
export default function WhatsappNumbers() {
  const [list, setList] = useState<SenderList | null>(null);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    callSenders()
      .then((result) => active && setList(result))
      .catch((loadError) => active && setError(messageOf(loadError)));
    return () => {
      active = false;
    };
  }, []);

  const full = !!list && list.numbers.length >= list.max;

  const add = async () => {
    if (!list || saving || full) return;
    const mobile = normalizeMobile(value);
    if (!mobile) return setError("Enter a valid mobile number.");
    if (list.numbers.includes(mobile)) return setError("This number is already in the list.");
    setError("");
    setSaving(true);
    try {
      setList(await callSenders([...list.numbers, mobile]));
      setValue("");
    } catch (saveError) {
      setError(messageOf(saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-6 rounded-xl border border-zinc-200 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary">
            <MessageCircle size={17} />
          </span>
          <div>
            <h3 className="text-base font-bold text-zinc-900">WhatsApp truck numbers</h3>
            <p className="mt-0.5 text-[12px] text-zinc-500">
              Only truck messages from these mobiles update Transport.
            </p>
          </div>
        </div>
        {list && (
          <span className="shrink-0 text-[12px] font-semibold text-zinc-500">
            {list.numbers.length} / {list.max}
          </span>
        )}
      </div>

      {list && !list.inUse && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          WhatsApp messages do not update this site at the moment, so this list has no effect.
        </p>
      )}

      {!list && !error && (
        <p className="mt-4 flex items-center gap-2 text-[12px] text-zinc-500">
          <Spinner size={14} /> Loading numbers…
        </p>
      )}

      {list && (
        <>
          <ul className="mt-4 divide-y divide-zinc-100 rounded-lg border border-zinc-200">
            {list.numbers.length === 0 && (
              <li className="px-3 py-3 text-[12px] text-zinc-500">
                No numbers. Messages from everyone are ignored.
              </li>
            )}
            {list.numbers.map((mobile) => (
              <li key={mobile} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-xs font-semibold text-zinc-900">{formatMobile(mobile)}</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setRemoving(mobile)}
                  aria-label={`Remove ${formatMobile(mobile)}`}
                  className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void add();
            }}
          >
            <input
              value={value}
              inputMode="tel"
              disabled={saving || full}
              onChange={(event) => {
                setValue(event.target.value);
                if (error) setError("");
              }}
              placeholder={full ? `Limit of ${list.max} reached. Remove one to add another.` : "Mobile number, e.g. 98765 43210"}
              aria-label="Mobile number to allow"
              className="flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary-light disabled:bg-zinc-100 md:max-w-md"
            />
            <button type="submit" disabled={saving || full || !value.trim()} className={PRIMARY_BUTTON_CLASS}>
              {saving ? (
                <BusyLabel>Saving...</BusyLabel>
              ) : (
                <>
                  <Plus size={14} /> Add number
                </>
              )}
            </button>
          </form>
          <p className="mt-2 text-[12px] text-zinc-500">
            While Meta&apos;s test number is used, each mobile must also be added in Meta.
            {list.updatedBy ? ` Last changed by ${list.updatedBy}.` : ""}
          </p>
        </>
      )}

      {error && (
        <p role="alert" className="mt-2 text-[12px] text-red-600">
          {error}
        </p>
      )}

      <ConfirmDialog
        open={removing !== null}
        title="Remove number"
        message={`Truck messages from ${formatMobile(removing)} will no longer update jobs.`}
        confirmLabel="Remove"
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!list) return;
          setList(await callSenders(list.numbers.filter((mobile) => mobile !== removing)));
          setError("");
          setRemoving(null);
        }}
      />
    </section>
  );
}
