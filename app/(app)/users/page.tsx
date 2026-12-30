"use client";

import { useEffect, useState } from "react";
import { createUser, getUsers, deleteUserData, updateUserData, User } from "@/lib/auth";
import { APP_MODULE_OPTIONS, BOOKING_TAB_OPTIONS, IMPORT_MODULE_OPTIONS } from "@/types/importRoles";
import type {
    AppModuleKey,
    BookingTabKey,
    ImportModuleKey,
    ModuleAccessKey,
    ModuleAccessLevel,
    ModuleAccessMap,
} from "@/types/importRoles";
import { getCfsList } from "@/lib/cfs/cfs";
import { Cfs } from "@/types/cfs";
import { getSezList } from "@/lib/sez/sez";
import { Sez } from "@/types/sez";
import { Eye, EyeOff, Plus, UserCog } from "lucide-react";
import ModuleHeader from "@/components/ModuleHeader";
import IcegateUpdate from "@/components/admin/IcegateUpdate";
import WhatsappNumbers from "@/components/admin/WhatsappNumbers";
import { formatMobile, normalizeMobile } from "@/lib/mobile";
import { BOOKINGS_ENABLED } from "@/lib/import/bookingWorkflow";
import { BusyLabel, ProgressBar, TableSkeleton } from "@/components/shared/Loader";
import ActionMenu from "@/components/shared/ActionMenu";
import { TOOLBAR_FIELD_CLASS } from "@/components/shared/ColumnsMenu";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import {
  DrawerFooter,
  DrawerHeader,
  FormSection,
  PRIMARY_BUTTON_CLASS,
  SECONDARY_BUTTON_CLASS,
} from "@/components/shared/DrawerParts";
import StatusChip from "@/components/shared/StatusChip";
import TablePager from "@/components/shared/TablePager";
import { usePageSize } from "@/components/shared/usePageSize";
import { Info } from "@/components/freightForward/DetailParts";

const ROLE_LABELS: Record<string, string> = {
    admin: "Admin",
    user: "User",
    accountant: "Accountant",
};

type FormErrors = {
    username?: string;
    email?: string;
    mobile?: string;
    password?: string;
};

const emptyUserForm = (): User => ({
    username: "",
    email: "",
    mobile: "",
    password: "",
    role: "user",
    importRoles: [],
    appModules: [],
    moduleAccess: {},
    importCfsNames: [],
    importSezNames: [],
    allowDuplicateMbl: false,
});

/** Drops levels for modules that are no longer checked. */
function withoutAccessLevel(access: ModuleAccessMap | undefined, key: ModuleAccessKey) {
    const next = { ...(access ?? {}) };
    delete next[key];
    return next;
}

function ModuleAccessOption({
    label,
    checked,
    level,
    onToggle,
    onLevelChange,
}: {
    label: string;
    checked: boolean;
    level: ModuleAccessLevel;
    onToggle: () => void;
    onLevelChange: (level: ModuleAccessLevel) => void;
}) {
    return (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-2.5 py-2 text-[12px] text-zinc-700">
            <label className="flex min-w-0 cursor-pointer items-center gap-2">
                <input type="checkbox" checked={checked} onChange={onToggle} />
                <span className="truncate">{label}</span>
            </label>
            {checked && (
                <div className="flex shrink-0 overflow-hidden rounded-md border border-zinc-200">
                    {(["view", "edit"] as const).map((option) => (
                        <button
                            key={option}
                            type="button"
                            onClick={() => onLevelChange(option)}
                            className={`px-1.5 py-0.5 text-[11px] font-medium ${
                                level === option
                                    ? "bg-primary text-white"
                                    : "bg-white text-zinc-500 hover:bg-zinc-50"
                            }`}
                        >
                            {option === "view" ? "View" : "Edit"}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function UsersPage() {
    const [users, setUsers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [deleteUser, setDeleteUser] = useState<{ id: string; username?: string } | null>(null);
    const [search, setSearch] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState<any>(null);
    const [viewOpen, setViewOpen] = useState(false);
    const [page, setPage] = useState(1);
    const [errors, setErrors] = useState<FormErrors>({});
    const [submitError, setSubmitError] = useState("");
    const [roleFilter, setRoleFilter] = useState("all");
    const [rowsPerPage, setRowsPerPage] = usePageSize("users.pageSize.v1");

    const [form, setForm] = useState<User>(emptyUserForm());

    const [cfsList, setCfsList] = useState<Cfs[]>([]);
    const [sezList, setSezList] = useState<Sez[]>([]);

    const toggleAppModule = (role: AppModuleKey) => {
        setForm((current) => {
            const existing = current.appModules ?? [];
            const next = existing.includes(role)
                ? existing.filter((entry) => entry !== role)
                : [...existing, role];
            return {
                ...current,
                appModules: next,
                moduleAccess: next.includes(role)
                    ? current.moduleAccess
                    : withoutAccessLevel(current.moduleAccess, role),
            };
        });
    };

    const setModuleLevel = (key: ModuleAccessKey, level: ModuleAccessLevel) => {
        setForm((current) => ({
            ...current,
            moduleAccess: { ...(current.moduleAccess ?? {}), [key]: level },
        }));
    };

    const moduleLevel = (key: ModuleAccessKey): ModuleAccessLevel =>
        form.moduleAccess?.[key] === "view" ? "view" : "edit";

    /** Having a level is what opens these tabs, so ticking one gives it a level. */
    const toggleBookingTab = (tab: BookingTabKey) => {
        setForm((current) => ({
            ...current,
            moduleAccess: current.moduleAccess?.[tab]
                ? withoutAccessLevel(current.moduleAccess, tab)
                : { ...(current.moduleAccess ?? {}), [tab]: "edit" },
        }));
    };

    const toggleImportRole = (role: ImportModuleKey) => {
        setForm((current) => {
            const existing = current.importRoles ?? [];
            const next = existing.includes(role)
                ? existing.filter((entry) => entry !== role)
                : [...existing, role];
            return {
                ...current,
                importRoles: next,
                moduleAccess: next.includes(role)
                    ? current.moduleAccess
                    : withoutAccessLevel(current.moduleAccess, role),
            };
        });
    };

    const toggleImportCfs = (name: string) => {
        setForm((current) => {
            const existing = current.importCfsNames ?? [];
            const next = existing.includes(name)
                ? existing.filter((entry) => entry !== name)
                : [...existing, name];
            return { ...current, importCfsNames: next };
        });
    };

    const toggleImportSez = (name: string) => {
        setForm((current) => {
            const existing = current.importSezNames ?? [];
            const next = existing.includes(name)
                ? existing.filter((entry) => entry !== name)
                : [...existing, name];
            return { ...current, importSezNames: next };
        });
    };

    const loadUsers = async () => {
        setLoading(true);
        try {
            setUsers(await getUsers());
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadUsers();
        void getCfsList().then(setCfsList);
        void getSezList().then(setSezList);
    }, []);

    const validate = (): boolean => {
        const newErrors: FormErrors = {};

        if (!form.username.trim()) {
            newErrors.username = "Username is required.";
        }

        if (!form.email.trim()) {
            newErrors.email = "Email is required.";
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
            newErrors.email = "Enter a valid email address.";
        } else {
            const duplicate = users.some(
                (u) =>
                    u.email?.toLowerCase() === form.email.toLowerCase() &&
                    u.id !== selectedUser?.id
            );
            if (duplicate) {
                newErrors.email = "This email is already in use.";
            }
        }

        // New users need a mobile number (used for "Forgot password" OTP);
        // existing users can have theirs added later.
        if (!form.mobile?.trim()) {
            if (!selectedUser) newErrors.mobile = "Mobile number is required.";
        } else {
            const mobile = normalizeMobile(form.mobile);
            if (!mobile) {
                newErrors.mobile = "Enter a valid mobile number.";
            } else if (users.some((u) => normalizeMobile(u.mobile) === mobile && u.id !== selectedUser?.id)) {
                newErrors.mobile = "This mobile number is already used by another user.";
            }
        }

        // Editing: blank keeps the current password (passwords are never shown or stored here).
        if (!form.password.trim()) {
            if (!selectedUser) newErrors.password = "Password is required.";
        } else if (form.password.length < 6) {
            newErrors.password = "Password must be at least 6 characters.";
        }

        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSave = async () => {
        if (saving) return;
        setSubmitError("");
        if (!validate()) return;

        setSaving(true);
        try {
            if (selectedUser) {
                await updateUserData(selectedUser.id, form);
            } else {
                await createUser(form);
            }

            setForm(emptyUserForm());
            setErrors({});
            setDrawerOpen(false);
            setSelectedUser(null);
            loadUsers();
        } catch (err: any) {
            setSubmitError(err?.message || "Something went wrong. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteUser) return;
        await deleteUserData(deleteUser.id);
        setDeleteUser(null);
        loadUsers();
    };

    const openAddDrawer = () => {
        setSelectedUser(null);
        setForm(emptyUserForm());
        setErrors({});
        setSubmitError("");
        setDrawerOpen(true);
    };

    const openEditDrawer = (user: any) => {
        setSelectedUser(user);
        setForm({
            username: user.username,
            email: user.email,
            mobile: user.mobile ?? "",
            password: "",
            role: user.role,
            importRoles: user.importRoles ?? [],
            appModules: user.appModules ?? [],
            moduleAccess: user.moduleAccess ?? {},
            importCfsNames: user.importCfsNames ?? [],
            importSezNames: user.importSezNames ?? [],
            allowDuplicateMbl: user.allowDuplicateMbl === true,
        });
        setErrors({});
        setSubmitError("");
        setDrawerOpen(true);
    };

    const filteredUsers = users.filter((user) => {
        const matchesSearch =
            user.username?.toLowerCase().includes(search.toLowerCase()) ||
            user.email?.toLowerCase().includes(search.toLowerCase());

        const matchesRole =
            roleFilter === "all" || user.role === roleFilter;

        return matchesSearch && matchesRole;
    });

    const totalPages = Math.max(1, Math.ceil(filteredUsers.length / rowsPerPage));
    // Deleting the last row of the last page must not leave an empty page.
    const currentPage = Math.min(page, totalPages);
    const currentUsers = filteredUsers.slice(
        (currentPage - 1) * rowsPerPage,
        currentPage * rowsPerPage
    );

    const closeDrawer = () => {
        setDrawerOpen(false);
        setSelectedUser(null);
        setErrors({});
    };

    const FieldError = ({ msg }: { msg?: string }) =>
        msg ? <p className="mt-1 text-[12px] text-red-500">{msg}</p> : null;

    const inputClass = (hasError: boolean) =>
        `w-full rounded-xl border px-3 py-2 text-xs outline-none transition focus:ring-2 ${
            hasError
                ? "border-red-400 focus:ring-red-100"
                : "border-zinc-300 bg-white focus:border-primary focus:ring-primary-light"
        }`;

    return (
        <>
            <div>
                <ModuleHeader
                    title="Users"
                    description="Manage accounts, roles, and access."
                    art="id"
                    action={
                        <button
                            onClick={openAddDrawer}
                            className={PRIMARY_BUTTON_CLASS}
                        >
                            <Plus size={14} />
                            Add User
                        </button>
                    }
                />

                <div className="mb-4 flex flex-col gap-2 sm:flex-row">
                    <input
                        type="text"
                        placeholder="Search user..."
                        value={search}
                        onChange={(e) => {
                            setSearch(e.target.value);
                            setPage(1);
                        }}
                        className={`${TOOLBAR_FIELD_CLASS} flex-1 md:max-w-md`}
                    />

                    <select
                        value={roleFilter}
                        onChange={(e) => {
                            setRoleFilter(e.target.value);
                            setPage(1);
                        }}
                        className={TOOLBAR_FIELD_CLASS}
                    >
                        <option value="all">All Roles</option>
                        <option value="admin">Admin</option>
                        <option value="user">User</option>
                        <option value="accountant">Accountant</option>
                    </select>
                </div>

                <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
                  <div className="relative">
  <ProgressBar active={loading && users.length > 0} />
  <div className="overflow-visible">
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-[12px] font-semibold text-zinc-500">
          <th className="px-4 py-3">Username</th>
          <th className="px-4 py-3">Email</th>
          <th className="px-4 py-3">Mobile</th>
          <th className="px-4 py-3">Role</th>
          <th className="px-4 py-3 text-right">Actions</th>
        </tr>
      </thead>

      <tbody>
        {loading && users.length === 0 ? (
          <TableSkeleton columns={5} label="Loading users…" />
        ) : currentUsers.length === 0 ? (
          <tr>
            <td
              colSpan={5}
              className="px-4 py-12 text-center text-zinc-500"
            >
              No users found
            </td>
          </tr>
        ) : (
          currentUsers.map((user) => (
            <tr
              key={user.id}
              className="border-b border-zinc-100 transition-colors hover:bg-zinc-50"
            >
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-light text-[12px] font-bold text-primary">
                    {user.username?.charAt(0)?.toUpperCase()}
                  </div>

                  <span className="font-bold text-zinc-900">
                    {user.username}
                  </span>
                </div>
              </td>

              <td className="px-4 py-3 text-zinc-600">
                {user.email}
              </td>

              <td className="px-4 py-3 text-zinc-600">
                {user.mobile ? (
                  formatMobile(user.mobile)
                ) : (
                  <StatusChip label="Not added" tone="pending" />
                )}
              </td>

              <td className="px-4 py-3">
                <StatusChip
                  label={ROLE_LABELS[user.role] ?? user.role ?? "—"}
                  tone={user.role === "admin" ? "info" : user.role === "accountant" ? "pending" : "off"}
                />
              </td>

              <td className="px-4 py-3 text-right">
                <ActionMenu
                  onView={() => {
                    setSelectedUser(user);
                    setViewOpen(true);
                  }}
                  onEdit={() => openEditDrawer(user)}
                  onDelete={() => setDeleteUser(user)}
                />
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  </div>
</div>
                </div>

                <TablePager
                    page={currentPage - 1}
                    pageSize={rowsPerPage}
                    total={filteredUsers.length}
                    totalPages={totalPages}
                    onPageChange={(next) => setPage(next + 1)}
                    onPageSizeChange={(size) => {
                        setRowsPerPage(size);
                        setPage(1);
                    }}
                />

                <WhatsappNumbers />
                <IcegateUpdate />
            </div>

            {drawerOpen && (
                <div
                    className="fixed inset-0 animate-fade-in z-40 bg-navy/40 backdrop-blur-[2px]"
                    onClick={closeDrawer}
                />
            )}

            <div
                className={`fixed top-0 right-0 z-50 flex h-full w-full max-w-2xl flex-col bg-background shadow-2xl transition-transform duration-300 ${
                    drawerOpen ? "translate-x-0" : "translate-x-full"
                }`}
            >
                <DrawerHeader
                    icon={UserCog}
                    eyebrow="Users"
                    title={selectedUser ? "Edit User" : "Add User"}
                    subtitle={selectedUser?.username}
                    onClose={closeDrawer}
                />
                <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">

                    {submitError && (
                        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
                            {submitError}
                        </div>
                    )}

                    <div className="space-y-4">
                        <FormSection step={1} title="Account" description="Login details and role.">
                          <div>
                              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                                  Username <span className="text-red-500">*</span>
                              </label>
                              <input
                                  placeholder="Enter username"
                                  value={form.username}
                                  onChange={(e) => {
                                      setForm({ ...form, username: e.target.value });
                                      if (errors.username) setErrors({ ...errors, username: undefined });
                                  }}
                                  className={inputClass(!!errors.username)}
                              />
                              <FieldError msg={errors.username} />
                          </div>

                          <div>
                              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                                  Email <span className="text-red-500">*</span>
                              </label>
                              <input
                                  placeholder="Enter email"
                                  value={form.email}
                                  onChange={(e) => {
                                      setForm({ ...form, email: e.target.value });
                                      if (errors.email) setErrors({ ...errors, email: undefined });
                                  }}
                                  className={inputClass(!!errors.email)}
                              />
                              <FieldError msg={errors.email} />
                          </div>

                          <div>
                              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                                  Mobile number {selectedUser ? null : <span className="text-red-500">*</span>}{" "}
                                  <span className="text-zinc-400">(OTP for &quot;Forgot password&quot; is sent here)</span>
                              </label>
                              <input
                                  placeholder="e.g. 98765 43210"
                                  inputMode="tel"
                                  value={form.mobile ?? ""}
                                  onChange={(e) => {
                                      setForm({ ...form, mobile: e.target.value });
                                      if (errors.mobile) setErrors({ ...errors, mobile: undefined });
                                  }}
                                  className={inputClass(!!errors.mobile)}
                              />
                              <FieldError msg={errors.mobile} />
                          </div>

                          <div>
                              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                                  {selectedUser ? (
                                      <>New password <span className="text-zinc-400">(leave blank to keep current)</span></>
                                  ) : (
                                      <>Password <span className="text-red-500">*</span></>
                                  )}
                              </label>
                              <div className="relative">
                                  <input
                                      type={showPassword ? "text" : "password"}
                                      placeholder="Min. 6 characters"
                                      value={form.password}
                                      onChange={(e) => {
                                          setForm({ ...form, password: e.target.value });
                                          if (errors.password) setErrors({ ...errors, password: undefined });
                                      }}
                                      className={`${inputClass(!!errors.password)} pr-10`}
                                  />
                                  <button
                                      type="button"
                                      onClick={() => setShowPassword(!showPassword)}
                                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                                  >
                                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                  </button>
                              </div>
                              <FieldError msg={errors.password} />
                          </div>

                          <div>
                              <label className="mb-1 block text-[12px] font-medium text-zinc-600">
                                  Role
                              </label>
                              <select
                                  value={form.role}
                                  onChange={(e) => setForm({ ...form, role: e.target.value as User["role"] })}
                                  className={inputClass(false)}
                              >
                                  <option value="admin">Admin</option>
                                  <option value="user">User</option>
                                  <option value="accountant">Accountant</option>
                              </select>
                          </div>
                        </FormSection>

                        <FormSection step={2} title="Module access" description="What this user can open and change.">
                          <div>
                              <p className="mb-2 text-[11px] text-zinc-500">
                                  Leave a group unchecked for full access to that group (legacy). Checking items limits the user to those modules. For each checked module choose View (read only) or Edit.
                              </p>
                              {["Core", "Operations", "Freight Forward"].map((group) => (
                                  <div key={group} className="mb-3">
                                      <p className="mb-1 text-[11px] font-semibold text-zinc-700">
                                          {group}
                                      </p>
                                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                          {APP_MODULE_OPTIONS.filter((option) => option.group === group).map(
                                              (option) => {
                                                  const checked = (form.appModules ?? []).includes(option.value);
                                                  return (
                                                      <ModuleAccessOption
                                                          key={option.value}
                                                          label={option.label}
                                                          checked={checked}
                                                          level={moduleLevel(option.value)}
                                                          onToggle={() => toggleAppModule(option.value)}
                                                          onLevelChange={(level) => setModuleLevel(option.value, level)}
                                                      />
                                                  );
                                              }
                                          )}
                                      </div>
                                  </div>
                              ))}
                              <p className="mb-1 text-[11px] font-semibold text-zinc-700">
                                  Import
                              </p>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  {IMPORT_MODULE_OPTIONS.filter(
                                      (option) => option.value !== "bookings" || BOOKINGS_ENABLED
                                  ).map((option) => {
                                      const checked = (form.importRoles ?? []).includes(option.value);
                                      return (
                                          <ModuleAccessOption
                                              key={option.value}
                                              label={option.label}
                                              checked={checked}
                                              level={moduleLevel(option.value)}
                                              onToggle={() => toggleImportRole(option.value)}
                                              onLevelChange={(level) => setModuleLevel(option.value, level)}
                                          />
                                      );
                                  })}
                              </div>
                              {BOOKINGS_ENABLED && (
                                  <div className="mt-3">
                                      <p className="text-[11px] font-semibold text-zinc-700">
                                          Import – Bookings
                                      </p>
                                      <p className="mb-1 text-[11px] text-zinc-500">
                                          Driver salaries and loans. Only admins and users ticked here can open these tabs.
                                      </p>
                                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                          {BOOKING_TAB_OPTIONS.map((option) => (
                                              <ModuleAccessOption
                                                  key={option.value}
                                                  label={option.label}
                                                  checked={!!form.moduleAccess?.[option.value]}
                                                  level={moduleLevel(option.value)}
                                                  onToggle={() => toggleBookingTab(option.value)}
                                                  onLevelChange={(level) => setModuleLevel(option.value, level)}
                                              />
                                          ))}
                                      </div>
                                  </div>
                              )}
                              <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-2 text-[12px] text-zinc-700">
                                  <input
                                      type="checkbox"
                                      checked={!!form.allowDuplicateMbl}
                                      onChange={(e) => setForm({ ...form, allowDuplicateMbl: e.target.checked })}
                                  />
                                  Allow duplicate MBL entry
                              </label>
                          </div>
                        </FormSection>

                        {(form.importRoles ?? []).length > 0 && (
                            <FormSection step={3} title="Import zones" description="Limit the CFS and SEZ locations this user sees.">
                              <div className="grid gap-4 sm:grid-cols-2">
                                  <div>
                                      <label className="mb-2 block text-[12px] font-medium text-zinc-600">
                                          Import CFS zones
                                      </label>
                                      <p className="mb-2 text-[11px] text-zinc-500">
                                          Leave both CFS and SEZ unchecked to include every location. If you check any zone, the user only sees and acts on the selected CFS and SEZ names.
                                      </p>
                                      <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto">
                                          {cfsList.map((cfs) => {
                                              const checked = (form.importCfsNames ?? []).includes(cfs.name);
                                              return (
                                                  <label
                                                      key={cfs.id ?? cfs.name}
                                                      className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-2 text-[12px] text-zinc-700"
                                                  >
                                                      <input
                                                          type="checkbox"
                                                          checked={checked}
                                                          onChange={() => toggleImportCfs(cfs.name)}
                                                      />
                                                      {cfs.code ? `${cfs.code} — ${cfs.name}` : cfs.name}
                                                  </label>
                                              );
                                          })}
                                      </div>
                                  </div>
                                  <div>
                                      <label className="mb-2 block text-[12px] font-medium text-zinc-600">
                                          Import SEZ zones
                                      </label>
                                      <p className="mb-2 text-[11px] text-zinc-500">
                                          Check SEZ locations this user may act on, along with CFS above.
                                      </p>
                                      <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto">
                                          {sezList.map((sez) => {
                                              const checked = (form.importSezNames ?? []).includes(sez.name);
                                              return (
                                                  <label
                                                      key={sez.id ?? sez.name}
                                                      className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-2 text-[12px] text-zinc-700"
                                                  >
                                                      <input
                                                          type="checkbox"
                                                          checked={checked}
                                                          onChange={() => toggleImportSez(sez.name)}
                                                      />
                                                      {sez.code ? `${sez.code} — ${sez.name}` : sez.name}
                                                  </label>
                                              );
                                          })}
                                      </div>
                                  </div>
                              </div>
                            </FormSection>

                        )}

                    </div>
                </div>
                <DrawerFooter>
                    <button type="button" onClick={closeDrawer} className={SECONDARY_BUTTON_CLASS}>
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className={PRIMARY_BUTTON_CLASS}
                    >
                        {saving ? (
                            <BusyLabel>Saving…</BusyLabel>
                        ) : selectedUser ? (
                            "Update User"
                        ) : (
                            "Save User"
                        )}
                    </button>
                </DrawerFooter>
            </div>

            <ConfirmDialog
                open={!!deleteUser}
                title="Delete user"
                message={`Delete ${deleteUser?.username ?? "this user"}? They will no longer be able to log in.`}
                onCancel={() => setDeleteUser(null)}
                onConfirm={handleDelete}
            />

            {viewOpen && selectedUser && (
                <div className="fixed inset-0 animate-fade-in z-50 flex items-center justify-center bg-navy/40 p-4 backdrop-blur-[2px]">
                    <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl">
                        <h2 className="mb-4 text-base font-bold text-zinc-900">User Details</h2>
                        <div className="grid grid-cols-2 gap-4">
                            <Info label="Username" value={selectedUser.username} />
                            <Info label="Email" value={selectedUser.email} />
                            <Info label="Mobile" value={selectedUser.mobile ? formatMobile(selectedUser.mobile) : "—"} />
                            <Info label="Role" value={ROLE_LABELS[selectedUser.role] ?? selectedUser.role} />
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
        </>
    );
}
