"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Warehouse } from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import { Info } from "@/components/freightForward/DetailParts";
import { TOOLBAR_FIELD_CLASS } from "@/components/shared/ColumnsMenu";
import {
  DrawerFooter,
  DrawerHeader,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from "@/components/shared/DrawerParts";
import TablePager from "@/components/shared/TablePager";
import { usePageSize } from "@/components/shared/usePageSize";
import ActionMenu from "@/components/shared/ActionMenu";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { useCanEditAppModule } from "@/lib/import/useModuleAccess";
import { Cfs } from "@/types/cfs";
import { createCfs, deleteCfs, getCfsList, updateCfs } from "@/lib/cfs/cfs";
import { BusyLabel, ProgressBar, TableSkeleton } from "@/components/shared/Loader";

type FormErrors = Partial<Record<keyof Omit<Cfs, "id" | "createdAt">, string>>;

const emptyForm = { code: "", pan: "", name: "", bond: "" };

export default function CfsMasterPage() {
  const canEdit = useCanEditAppModule("operations_cfs");
  const [list, setList] = useState<Cfs[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [selected, setSelected] = useState<Cfs | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize("cfs.pageSize.v1");

  const load = async () => {
    setLoading(true);
    try {
      setList(await getCfsList());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.code?.toLowerCase().includes(q) ||
        item.pan?.toLowerCase().includes(q) ||
        item.name?.toLowerCase().includes(q) ||
        item.bond?.toLowerCase().includes(q)
    );
  }, [list, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  // Deleting the last row of the last page must not leave an empty page.
  const currentPage = Math.min(page, totalPages);
  const current = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const fieldClass = (key: keyof typeof emptyForm) =>
    `w-full rounded-xl border px-3 py-2 text-xs outline-none transition focus:ring-2 ${
      errors[key]
        ? "border-red-400 focus:ring-red-100"
        : "border-zinc-300 bg-white focus:border-primary focus:ring-primary-light"
    }`;

  const validate = (): boolean => {
    const next: FormErrors = {};
    if (!form.code.trim()) next.code = "Code is required.";
    if (!form.pan.trim()) next.pan = "PAN is required.";
    if (!form.name.trim()) next.name = "Name is required.";
    if (!form.bond.trim()) next.bond = "Bond is required.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const openAdd = () => {
    if (!canEdit) return;
    setSelected(null);
    setForm(emptyForm);
    setErrors({});
    setSubmitError("");
    setDrawerOpen(true);
  };

  const openEdit = (item: Cfs) => {
    if (!canEdit) return;
    setSelected(item);
    setForm({ code: item.code, pan: item.pan, name: item.name, bond: item.bond });
    setErrors({});
    setSubmitError("");
    setDrawerOpen(true);
  };

  const handleSave = async () => {
    if (!canEdit) return;
    setSubmitError("");
    if (!validate()) return;
    setSaving(true);
    try {
      if (selected?.id) {
        await updateCfs(selected.id, form);
      } else {
        await createCfs(form);
      }
      setDrawerOpen(false);
      setSelected(null);
      setForm(emptyForm);
      await load();
    } catch {
      setSubmitError("Unable to save CFS record. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId || !canEdit) return;
    await deleteCfs(deleteId);
    setDeleteId(null);
    await load();
  };

  return (
    <>
      <div>
        <ModuleHeader
          title="CFS Master"
          description="Manage CFS codes, PAN, names, and bond details."
          art="house"
          action={
            canEdit ? (
              <button type="button" onClick={openAdd} className={PRIMARY_BUTTON_CLASS}>
                <Plus size={14} />
                Add CFS
              </button>
            ) : null
          }
        />

        <input
          type="text"
          placeholder="Search by code, PAN, name, bond..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className={`${TOOLBAR_FIELD_CLASS} w-full md:max-w-md`}
        />

        <div className="relative mt-4 overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <ProgressBar active={loading && list.length > 0} />
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50">
                  {["Code", "PAN", "Name", "Bond", "Actions"].map((h) => (
                    <th
                      key={h}
                      className={`px-4 py-3 text-[12px] font-semibold text-zinc-500 ${
                        h === "Actions" ? "text-center" : "text-left"
                      }`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading && list.length === 0 ? (
                  <TableSkeleton columns={5} />
                ) : current.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-zinc-500">
                      No CFS records found.
                    </td>
                  </tr>
                ) : (
                  current.map((item) => (
                    <tr key={item.id} className="border-b border-zinc-100 hover:bg-zinc-50">
                      <td className="px-4 py-3 font-bold text-zinc-900">{item.code}</td>
                      <td className="px-4 py-3 text-zinc-600">{item.pan}</td>
                      <td className="px-4 py-3 text-zinc-600">{item.name}</td>
                      <td className="px-4 py-3 text-zinc-600">{item.bond}</td>
                      <td className="px-4 py-3 text-center">
                        <ActionMenu
                          onView={() => {
                            setSelected(item);
                            setViewOpen(true);
                          }}
                          showEdit={canEdit}
                          showDelete={canEdit}
                          onEdit={() => openEdit(item)}
                          onDelete={() => setDeleteId(item.id!)}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <TablePager
          page={currentPage - 1}
          pageSize={pageSize}
          total={filtered.length}
          totalPages={totalPages}
          onPageChange={(next) => setPage(next + 1)}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </div>

      {drawerOpen && (
        <div
          className="fixed inset-0 animate-fade-in z-40 bg-navy/40 backdrop-blur-sm"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <div
        className={`fixed right-0 top-0 z-50 flex h-full w-full max-w-lg flex-col bg-background shadow-2xl transition-transform duration-300 ${
          drawerOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <DrawerHeader
          icon={Warehouse}
          eyebrow="CFS Master"
          title={selected ? "Edit CFS" : "Add CFS"}
          subtitle="All fields are mandatory."
          onClose={() => setDrawerOpen(false)}
        />
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">

          {submitError && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
              {submitError}
            </div>
          )}

          <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-5">
            {(["code", "pan", "name", "bond"] as const).map((key) => (
              <div key={key}>
                <label className="mb-1 block text-[12px] font-medium capitalize text-zinc-600">
                  {key === "pan" ? "PAN" : key} <span className="text-red-500">*</span>
                </label>
                <input
                  value={form[key]}
                  onChange={(e) => {
                    setForm({ ...form, [key]: e.target.value });
                    if (errors[key]) setErrors({ ...errors, [key]: undefined });
                  }}
                  className={fieldClass(key)}
                />
                {errors[key] && (
                  <p className="mt-1 text-[12px] text-red-500">{errors[key]}</p>
                )}
              </div>
            ))}
          </div>
        </div>
        <DrawerFooter>
          <button type="button" onClick={() => setDrawerOpen(false)} className={SECONDARY_BUTTON_CLASS}>
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={saving} className={PRIMARY_BUTTON_CLASS}>
            {saving ? <BusyLabel>Saving...</BusyLabel> : "Save"}
          </button>
        </DrawerFooter>
      </div>

      {viewOpen && selected && (
        <div className="fixed inset-0 animate-fade-in z-50 flex items-center justify-center bg-navy/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-zinc-900">CFS Details</h3>
            <div className="mt-4 grid grid-cols-2 gap-4">
              <Info label="Code" value={selected.code} />
              <Info label="PAN" value={selected.pan} />
              <Info label="Name" value={selected.name} />
              <Info label="Bond" value={selected.bond} />
            </div>
            <button
              onClick={() => setViewOpen(false)}
              className={`mt-5 w-full ${PRIMARY_BUTTON_CLASS}`}
            >
              Close
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteId}
        title="Delete CFS"
        message="Are you sure you want to delete this CFS record?"
        onCancel={() => setDeleteId(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}
