"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import DriverMaster from "@/components/import/DriverMaster";
import ImportBookingPanel from "@/components/import/ImportBookingPanel";
import ImportBookingReports from "@/components/import/ImportBookingReports";
import { useImportPageSize } from "@/components/import/ImportPageSize";
import ImportSideDrawer, { buildImportDrawerNav } from "@/components/import/ImportSideDrawer";
import {
  ImportActionCell,
  ImportActionHeader,
  ImportCoreTableCells,
  ImportCoreTableHeaders,
  importRowClass,
  ImportSearchDownloadBar,
  IMPORT_TABLE_HEAD_CLASS,
  type ImportExtraColumn,
} from "@/components/import/ImportTableExtras";
import { useCfsScopedImportRecords, useImportTableRows } from "@/components/import/ImportTableState";
import { useImportZoneFilter } from "@/components/import/ImportZoneFilter";
import VehicleMaster from "@/components/import/VehicleMaster";
import { SECONDARY_BUTTON_CLASS } from "@/components/shared/DrawerParts";
import HorizontalDragScroll from "@/components/shared/HorizontalDragScroll";
import { BusyLabel, Spinner, TableSkeleton } from "@/components/shared/Loader";
import StatCard from "@/components/shared/StatCard";
import StatusChip from "@/components/shared/StatusChip";
import TablePager from "@/components/shared/TablePager";
import ViewSwitch from "@/components/shared/ViewSwitch";
import { getDrivers, invalidateDrivers } from "@/lib/drivers/drivers";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import { createBookingTestData, missingBookingSamples } from "@/lib/import/bookingTestData";
import {
  getImportBookingRows,
  getImportBookingStatus,
  getTruckBookings,
  isImportBookingCreated,
  matchesImportBookingCard,
  type BookingLookups,
  type ImportBookingCard,
  type ImportBookingRow,
} from "@/lib/import/bookingWorkflow";
import { copyRealJobsToDev } from "@/lib/import/copyRealJobs";
import type { ImportDateField } from "@/lib/import/dateFields";
import { formatDay } from "@/lib/import/etaGroups";
import { useLiveImportRecords } from "@/lib/import/importLiveStore";
import { getImportJobNo } from "@/lib/import/jobNumber";
import { isImportWorklistJob } from "@/lib/import/linerWorkflow";
import {
  canActOnImportModule,
  canExpandImportRow,
  getBookingTabLevel,
  hasImportModuleAccess,
  parseImportSessionUser,
} from "@/lib/import/permissions";
import {
  toggleImportSort,
  type ImportSortDir,
  type ImportSortKey,
} from "@/lib/import/sortImportRecords";
import { getImportTruckDetails } from "@/lib/import/transportWorkflow";
import { getKyc } from "@/lib/kyc/getKyc";
import { getVehicles } from "@/lib/vehicles/vehicles";
import type { FreightForward } from "@/types/freightForward";

const TABLE_COLUMNS: ImportExtraColumn[] = [
  { key: "truck", label: "Vehicle and pickup", short: true },
  { key: "status", label: "Booking", sortKey: "status", short: true },
];
const SHORT_CELLS = ["truck", "status"];
const COLUMN_COUNT = 27;

type Tab = "bookings" | "reports" | "masters";
const TABS: { key: Tab; label: string; description: string }[] = [
  {
    key: "bookings",
    label: "Bookings",
    description:
      "Each container is listed when its truck details are filled in Transport. Open one to create its booking.",
  },
  {
    key: "reports",
    label: "Reports",
    description:
      "Salary and advances of the drivers, trips of each vehicle, and a PDF per paying customer, for the dates you choose.",
  },
  {
    key: "masters",
    label: "Masters",
    description: "The drivers, with their salary and loans, and the vehicles that bookings choose from.",
  },
];

type Lookups = BookingLookups & { failed: boolean };

async function loadLookups(): Promise<Lookups> {
  const [drivers, vehicles, kyc] = await Promise.allSettled([
    getDrivers(),
    getVehicles(),
    getKyc(),
  ]);
  const names = kyc.status === "fulfilled" ? kyc.value.map((row) => row.companyName.trim()) : [];
  return {
    drivers: drivers.status === "fulfilled" ? drivers.value : [],
    vehicles: vehicles.status === "fulfilled" ? vehicles.value : [],
    customers: [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    failed: [drivers, vehicles, kyc].some((result) => result.status === "rejected"),
  };
}

const getImportJobs = (records: FreightForward[]) => records.filter(isImportWorklistJob);

export default function ImportBookingsPage() {
  const { records, setRecords, loading, loadError } = useLiveImportRecords(getImportJobs);
  const [lookups, setLookups] = useState<Lookups | null>(null);
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  /** rowKey of the open container. */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [activeCard, setActiveCard] = useState<ImportBookingCard | null>("pending");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dateField, setDateField] = useState<ImportDateField>("eta");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useImportPageSize();
  const [sortKey, setSortKey] = useState<ImportSortKey>("eta");
  const [sortDir, setSortDir] = useState<ImportSortDir>("asc");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const [user] = useState(() => parseImportSessionUser());
  const username = user?.username ?? "Unknown";
  const canExpand = canExpandImportRow(user, "bookings");
  const canAct = canActOnImportModule(user, "bookings");
  const reportsLevel = getBookingTabLevel(user, "booking_reports");
  const mastersLevel = getBookingTabLevel(user, "booking_masters");
  const allowed: Record<Tab, boolean> = {
    bookings: hasImportModuleAccess(user, "bookings"),
    reports: reportsLevel !== null,
    masters: mastersLevel !== null,
  };
  const tabs = TABS.filter(({ key }) => allowed[key]);
  const [chosenTab, setTab] = useState<Tab>("bookings");
  const openTab = tabs.find(({ key }) => key === chosenTab) ?? tabs[0];
  const tab = openTab?.key;
  const [master, setMaster] = useState<"driver" | "vehicle">("driver");

  const refreshLookups = useCallback(() => loadLookups().then(setLookups), []);
  useEffect(() => {
    void refreshLookups();
  }, [refreshLookups]);

  const userScoped = useCfsScopedImportRecords(records);
  const {
    scoped: zoneScoped,
    zoneSelect,
    zoneActive,
    clearZone,
  } = useImportZoneFilter(userScoped, () => setPage(0));
  // Every container is booked on its own, so each is a line of its own.
  const scoped = useMemo(() => getImportBookingRows(zoneScoped), [zoneScoped]);
  const created = useMemo(() => scoped.filter(isImportBookingCreated).length, [scoped]);
  const cards: { key: ImportBookingCard; label: string; value: number }[] = [
    { key: "pending", label: "Booking pending jobs", value: scoped.length - created },
    { key: "created", label: "Booking created jobs", value: created },
  ];

  const { filtered, totalPages, visibleRows, groupRow } = useImportTableRows({
    records: scoped,
    module: "bookings",
    search,
    dateFrom,
    dateTo,
    dateField,
    page,
    pageSize,
    sortKey,
    sortDir,
    activeCard,
    matchesCard: matchesImportBookingCard as (item: FreightForward, card: string) => boolean,
  });
  const openItem = visibleRows.find((item) => item.rowKey === openKey);

  const setFilter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setPage(0);
      set(value);
    };

  const shownError =
    error ||
    (loadError ? "Unable to load the jobs." : "") ||
    (lookups?.failed ? "Unable to load the driver, vehicle or customer list. Please reload the page." : "");

  return (
    <div>
      <div role="tablist" aria-label="Bookings" className="mb-4 flex gap-1 border-b border-zinc-200">
        {tabs.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setOpenKey(null);
              setNotice("");
              // Allowances and loans may have been entered elsewhere meanwhile.
              if (key === "reports") invalidateDrivers();
              // The masters may have changed on their tab.
              void refreshLookups();
            }}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              tab === key
                ? "border-primary text-primary"
                : "border-transparent text-zinc-500 hover:text-zinc-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <ModuleHeader
        art="truck"
        title="Import — Bookings"
        description={openTab?.description}
        action={
          IS_DEV_DB && tab === "bookings" && canAct && !loading ? (
            <div className="flex flex-wrap gap-2">
              <DevDataButton
                label="Bring real jobs"
                busyLabel="Bringing real jobs…"
                onError={setError}
                run={async () => {
                  const { found, copied, ready } = await copyRealJobsToDev();
                  setNotice(
                    `${copied} of ${found} real jobs were new or changed and are copied. Containers with truck details filled in on live: ${ready}.`
                  );
                }}
              />
              {missingBookingSamples(records).length ? (
                <DevDataButton
                  label="Create test data"
                  busyLabel="Creating test data…"
                  onError={setError}
                  run={async () => {
                    await createBookingTestData(records, username);
                    await refreshLookups();
                  }}
                />
              ) : null}
            </div>
          ) : undefined
        }
      />

      {shownError ? (
        <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
          {shownError}
        </p>
      ) : null}

      {tab === "reports" ? (
        <ImportBookingReports
          records={userScoped}
          drivers={lookups?.drivers ?? []}
          vehicles={lookups?.vehicles ?? []}
          loading={loading || !lookups}
          zoneLimited={userScoped.length < records.length}
          canAct={reportsLevel === "edit"}
          username={username}
          onDriversChanged={refreshLookups}
        />
      ) : tab === "masters" ? (
        <>
          <ViewSwitch
            label="Master"
            value={master}
            onChange={setMaster}
            options={[
              { value: "driver", label: "Drivers" },
              { value: "vehicle", label: "Vehicles" },
            ]}
          />
          {master === "driver" ? (
            <DriverMaster canEdit={mastersLevel === "edit"} />
          ) : (
            <VehicleMaster canEdit={mastersLevel === "edit"} />
          )}
        </>
      ) : tab === "bookings" ? (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {cards.map((card) => (
              <StatCard
                key={card.key}
                label={card.label}
                value={card.value}
                loading={loading}
                tone={card.key === "created" ? "done" : "pending"}
                selected={activeCard === card.key}
                onClick={() => {
                  setPage(0);
                  setActiveCard((current) => (current === card.key ? null : card.key));
                }}
              />
            ))}
          </div>

          <ImportSearchDownloadBar
            search={search}
            onSearchChange={setFilter(setSearch)}
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateFromChange={setFilter(setDateFrom)}
            onDateToChange={setFilter(setDateTo)}
            dateField={dateField}
            onDateFieldChange={setFilter(setDateField)}
            beforeFilters={zoneSelect}
            zoneActive={zoneActive}
            onClearZone={clearZone}
            tableScope="bookings"
            tableColumns={TABLE_COLUMNS}
            records={filtered}
            filePrefix="import-bookings"
            extraColumns={(item) => ({ Booking: getImportBookingStatus(item) })}
          />

          {notice ? (
            <p role="status" className="mt-3 rounded-xl border border-green-200 bg-done-light px-3 py-2 text-xs text-[#166534]">
              {notice}
            </p>
          ) : null}

          <HorizontalDragScroll
            scrollRef={tableScrollRef}
            className="mt-3 rounded-xl border border-zinc-200 bg-white"
          >
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className={IMPORT_TABLE_HEAD_CLASS}>
                <tr>
                  <ImportCoreTableHeaders
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onSort={(key) => {
                      const next = toggleImportSort(sortKey, sortDir, key);
                      setSortKey(next.sortKey);
                      setSortDir(next.sortDir);
                    }}
                    extraColumns={TABLE_COLUMNS}
                    scope="bookings"
                  />
                  <ImportActionHeader />
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton columns={COLUMN_COUNT} label="Loading bookings…" />
                ) : visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={COLUMN_COUNT} className="px-4 py-10 text-center text-zinc-400">
                      No jobs found.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((item, index) => (
                    <Fragment key={item.rowKey}>
                      {groupRow(index)}
                      <BookingRow
                        item={item}
                        expanded={openKey === item.rowKey}
                        busy={updatingKey === item.rowKey}
                        canExpand={canExpand}
                        canAct={canAct}
                        onOpen={() => {
                          setNotice("");
                          setOpenKey(item.rowKey);
                        }}
                      />
                    </Fragment>
                  ))
                )}
              </tbody>
            </table>
          </HorizontalDragScroll>

          <TablePager
            page={page}
            pageSize={pageSize}
            total={filtered.length}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setFilter(setPageSize)}
          />

          {openItem ? (
            <ImportSideDrawer
              key={openItem.rowKey}
              section="Bookings"
              item={openItem}
              busy={updatingKey === openItem.rowKey}
              nav={buildImportDrawerNav(
                visibleRows.map((item) => ({ ...item, id: item.rowKey })),
                openItem.rowKey,
                setOpenKey
              )}
              onClose={() => setOpenKey(null)}
            >
              {lookups ? (
                <ImportBookingPanel
                  item={openItem}
                  lookups={lookups}
                  username={username}
                  busy={updatingKey === openItem.rowKey}
                  canAct={canAct}
                  onBusy={setUpdatingKey}
                  onVehicleAdded={refreshLookups}
                  onSaved={(updated, message) => {
                    setRecords((current) =>
                      current.map((record) => (record.id === updated.id ? updated : record))
                    );
                    setNotice(
                      [`${message} for ${getImportJobNo(updated)}`, openItem.containerNumber]
                        .filter(Boolean)
                        .join(" · ")
                    );
                  }}
                />
              ) : (
                <p className="text-xs text-zinc-500">
                  <BusyLabel>Loading drivers, vehicles and customers…</BusyLabel>
                </p>
              )}
            </ImportSideDrawer>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function BookingRow({
  item,
  expanded,
  busy,
  canExpand,
  canAct,
  onOpen,
}: {
  item: ImportBookingRow;
  expanded: boolean;
  busy: boolean;
  canExpand: boolean;
  canAct: boolean;
  onOpen: () => void;
}) {
  const created = isImportBookingCreated(item);
  // The line has one truck and at most one booking.
  const [booking] = getTruckBookings(item);
  const [truck] = getImportTruckDetails(item);
  const vehicle = booking?.vehicleNo ?? truck.importVehicleNo?.trim();
  const pickup = booking?.pickupDate ?? truck.importPickupDate;
  return (
    <tr
      onClick={canExpand ? onOpen : undefined}
      className={importRowClass({ clickable: canExpand, expanded })}
    >
      <ImportCoreTableCells
        item={item}
        scope="bookings"
        shortCells={SHORT_CELLS}
        extraCells={{
          truck: (
            <td className="px-3 py-3">
              <span className="block whitespace-nowrap font-medium text-zinc-900">
                {vehicle || "No vehicle yet"}
              </span>
              {pickup ? <span className="block text-[12px] text-zinc-500">{formatDay(pickup)}</span> : null}
            </td>
          ),
          status: (
            <td className="px-3 py-2.5">
              {busy ? (
                <StatusChip label="Saving..." icon={<LoaderCircle size={12} className="animate-spin" />} />
              ) : (
                <StatusChip label={getImportBookingStatus(item)} tone={created ? "done" : "pending"} />
              )}
            </td>
          ),
        }}
      />
      <ImportActionCell
        busy={busy}
        primary={canAct && !created}
        label={canExpand ? (canAct && !created ? "Create booking" : "View") : undefined}
      />
    </tr>
  );
}

/** Fills dev data; not shown on live. */
function DevDataButton({
  label,
  busyLabel,
  run,
  onError,
}: {
  label: string;
  busyLabel: string;
  run: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [running, setRunning] = useState(false);
  const start = async () => {
    setRunning(true);
    onError("");
    try {
      await run();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Unable to fill the dev data.");
    } finally {
      setRunning(false);
    }
  };
  return (
    <button type="button" disabled={running} onClick={() => void start()} className={SECONDARY_BUTTON_CLASS}>
      {running ? <Spinner size={14} /> : null}
      {running ? busyLabel : label}
    </button>
  );
}
