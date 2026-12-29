"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  FileSpreadsheet,
} from "lucide-react";

import ModuleHeader from "@/components/ModuleHeader";

import KycDrawer from "@/components/kyc/DrawerKyc";
import KycViewDrawer from "@/components/kyc/drawviewKyc";
import KycSearch from "@/components/kyc/searchKyc";

import { Kyc } from "@/types/kyc";

import { getKyc } from "@/lib/kyc/getKyc";
import { searchKyc } from "@/lib/kyc/searchKyc";
import { deleteKyc } from "@/lib/kyc/deleteKyc";
import { isGstActive } from "@/lib/gst/parseGstStatus";
import ActionMenu from "@/components/shared/ActionMenu";
import { TOOLBAR_BUTTON_CLASS } from "@/components/shared/ColumnsMenu";
import { PRIMARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import StatusChip from "@/components/shared/StatusChip";
import TablePager from "@/components/shared/TablePager";
import { usePageSize } from "@/components/shared/usePageSize";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import { useCanEditAppModule } from "@/lib/import/useModuleAccess";
import { exportKycToExcel } from "@/lib/kyc/exportKycExcel";
import { ProgressBar, Spinner, TableSkeleton } from "@/components/shared/Loader";

function KycGstChip({ status }: { status?: string }) {
  if (!status) return <span className="text-zinc-500">—</span>;
  const active = isGstActive(status);
  if (active === true) return <StatusChip label="GST Active" tone="done" />;
  if (active === false) return <StatusChip label="GST Inactive" tone="bad" />;
  return <StatusChip label={status} tone="off" />;
}

export default function KycPage() {
  const canEdit = useCanEditAppModule("kyc");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [kycList, setKycList] = useState<Kyc[]>([]);

  const [search, setSearch] = useState("");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize("kyc.pageSize.v1");

  const [drawerOpen, setDrawerOpen] = useState(false);

  const [viewOpen, setViewOpen] = useState(false);

  const [selected, setSelected] = useState<Kyc | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const handleSearch = useCallback((value: string) => {
    setSearch((prev) => {
      if (prev !== value) setPage(1);
      return value;
    });
  }, []);

  async function loadData() {
    setLoading(true);

    try {
      let data: Kyc[];

      if (search.trim()) {
        data = await searchKyc(search.trim());
      } else {
        data = await getKyc();
      }

      setKycList(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [search]);

  const totalPages = Math.max(1, Math.ceil(kycList.length / pageSize));
  // Deleting the last row of the last page must not leave an empty page.
  const currentPage = Math.min(page, totalPages);

  const currentData = useMemo(() => {
    const start = (currentPage - 1) * pageSize;

    return kycList.slice(start, start + pageSize);
  }, [kycList, currentPage, pageSize]);

  const handleDelete = async () => {
    if (!deleteId || !canEdit) return;
    await deleteKyc(deleteId);
    setDeleteId(null);
    loadData();
  };

  const openAddDrawer = () => {
    if (!canEdit) return;
    setSelected(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (item: Kyc) => {
    if (!canEdit) return;
    setSelected(item);
    setDrawerOpen(true);
  };

  const openViewDrawer = (item: Kyc) => {
    setSelected(item);
    setViewOpen(true);
  };

  const handleGenerateFile = async () => {
    setExporting(true);
    try {
      const data = await getKyc();
      if (!data.length) return;
      exportKycToExcel(data);
    } finally {
      setExporting(false);
    }
  };

  return (<>
  <div>
    <ModuleHeader
      title="KYC"
      description="Manage customer KYC information and documents."
      art="id"
      action={
        canEdit ? (
          <button type="button" onClick={openAddDrawer} className={PRIMARY_BUTTON_CLASS}>
            <Plus size={16} />
            Add KYC
          </button>
        ) : null
      }
    />

    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <KycSearch value={search} onSearch={handleSearch} />
      <button
        type="button"
        onClick={handleGenerateFile}
        disabled={!kycList.length || exporting}
        className={TOOLBAR_BUTTON_CLASS}
      >
        {exporting ? <Spinner size={16} /> : <FileSpreadsheet size={16} />}
        {exporting ? "Generating…" : "Generate File"}
      </button>
    </div>

    <div className="relative mt-4 overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <ProgressBar active={loading && kycList.length > 0} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-[12px] text-zinc-500">
            <tr>
              {["File No", "LOI No", "Company", "GST status", "Contact"].map((label) => (
                <th key={label} className="px-4 py-3 font-semibold">
                  {label}
                </th>
              ))}
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>

          <tbody>
            {loading && kycList.length === 0 ? (
              <TableSkeleton columns={6} />
            ) : currentData.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="py-10 text-center text-zinc-500"
                >
                  No KYC records found.
                </td>
              </tr>
            ) : (
              currentData.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => openViewDrawer(item)}
                  className="cursor-pointer border-b border-zinc-100 hover:bg-zinc-50"
                >
                  <td className="px-4 py-3 font-bold text-zinc-900">{item.fileNo || "—"}</td>
                  <td className="px-4 py-3 text-zinc-700">{item.loiNo || "—"}</td>
                  <td className="px-4 py-3">
                    <span className="block font-semibold text-zinc-900">{item.companyName}</span>
                    <span className="mt-0.5 block text-[12px] text-zinc-500">
                      {item.gstin ? `GSTIN ${item.gstin}` : "No GSTIN"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <KycGstChip status={item.gstStatus} />
                  </td>
                  <td className="px-4 py-3 text-zinc-700">
                    <span className="block">{item.email || "—"}</span>
                    <span className="mt-0.5 block text-[12px] text-zinc-500">{item.phone}</span>
                  </td>
                  <td
                    className="px-4 py-3 text-right"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <ActionMenu
                      onView={() => openViewDrawer(item)}
                      onEdit={() => openEditDrawer(item)}
                      onDelete={() => setDeleteId(item.id!)}
                      showEdit={canEdit}
                      showDelete={canEdit}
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
      total={kycList.length}
      totalPages={totalPages}
      onPageChange={(next) => setPage(next + 1)}
      onPageSizeChange={(size) => {
        setPageSize(size);
        setPage(1);
      }}
    />
  </div>

  <KycDrawer
    open={drawerOpen}
    onClose={() => setDrawerOpen(false)}
    selected={selected}
    onSaved={() => {
      loadData();
      setDrawerOpen(false);
    }}
  />

<KycViewDrawer
  open={viewOpen}
  onClose={() => setViewOpen(false)}
  kyc={selected}
/>

<ConfirmDialog
  open={!!deleteId}
  title="Delete KYC"
  message="Are you sure you want to delete this KYC record?"
  onCancel={() => setDeleteId(null)}
  onConfirm={handleDelete}
/>
</>
);
}