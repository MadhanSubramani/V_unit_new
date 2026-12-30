"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Anchor,
  ArrowLeftRight,
  ArrowUpFromLine,
  CalendarCheck,
  CalendarClock,
  ChevronDown,
  ClipboardList,
  FileInput,
  FileOutput,
  House,
  LayoutList,
  LogOut,
  Menu,
  PackageOpen,
  Receipt,
  Settings,
  ShieldCheck,
  Ship,
  StickyNote,
  Trash2,
  Truck,
  Users,
  Warehouse,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  canOpenBookings,
  hasAppModuleAccess,
  hasImportModuleAccess,
  isImportAdmin,
  parseImportSessionUser,
} from "@/lib/import/permissions";
import type { ImportModuleKey } from "@/types/importRoles";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import { BOOKINGS_ENABLED } from "@/lib/import/bookingWorkflow";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import {
  loadSessionProfile,
  logout,
  readSessionProfile,
  storeSessionProfile,
  watchSessionProfile,
} from "@/lib/auth";
import AppUpdateBanner from "@/components/AppUpdateBanner";
import SantaCap from "@/components/shared/SantaCap";
import { LinkIcon, PageLoader } from "@/components/shared/Loader";

const OPERATIONS_SUB = [
  { href: "/operations/cfs", label: "CFS Master", icon: Warehouse, module: "operations_cfs" as const },
  { href: "/operations/sez", label: "SEZ Master", icon: Warehouse, module: "operations_sez" as const },
  { href: "/operations/configurations", label: "Configurations", icon: Settings, module: "operations_config" as const },
] as const;

const FREIGHT_FORWARD_SUB = [
  { href: "/freight-forward/eta-updater", label: "ETA Updater", icon: CalendarClock, adminOnly: false, module: "freight_eta" as const },
  { href: "/freight-forward", label: "Job List", icon: LayoutList, adminOnly: false, module: "freight_forward" as const },
  { href: "/freight-forward/trash", label: "Trash", icon: Trash2, adminOnly: true, module: "freight_forward" as const },
] as const;

const IMPORT_SUB: {
  href: string;
  label: string;
  icon: typeof Ship;
  enabled: boolean;
  module?: ImportModuleKey | "trash";
}[] = [
  { href: "/import/eta-updater", label: "ETA Updater", icon: CalendarClock, enabled: true, module: "eta" },
  { href: "/import/worklist", label: "Job List", icon: ClipboardList, enabled: true, module: "worklist" },
  { href: "/import/liner", label: "Liner", icon: Anchor, enabled: true, module: "liner" },
  { href: "/import/boe-in", label: "Z type BE", icon: FileInput, enabled: true, module: "ztype" },
  { href: "/import/transport", label: "Transport", icon: Truck, enabled: true, module: "transport" },
  { href: "/import/bookings", label: "Bookings", icon: CalendarCheck, enabled: true, module: "bookings" },
  { href: "/import/boe-out", label: "T type BE", icon: FileOutput, enabled: true, module: "ttype" },
  { href: "/import/in-out", label: "In & Out", icon: ArrowLeftRight, enabled: true, module: "inout" },
  { href: "/import/accounts", label: "Accounts", icon: Receipt, enabled: true, module: "accounts" },
  { href: "/import/trash", label: "Trash", icon: Trash2, enabled: true, module: "trash" },
];

/** Import menu item visible to this user: only the sections assigned to them. */
function canSeeImportItem(
  user: ReturnType<typeof parseImportSessionUser>,
  module: ImportModuleKey | "trash" | undefined
) {
  if (module === "trash") return isImportAdmin(user);
  if (module === "bookings") return BOOKINGS_ENABLED && canOpenBookings(user);
  return !!module && hasImportModuleAccess(user, module);
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [user, setUser] = useState<ReturnType<typeof parseImportSessionUser>>(null);
  const [operationsOpen, setOperationsOpen] = useState(
    pathname.startsWith("/operations")
  );
  const [freightOpen, setFreightOpen] = useState(
    pathname.startsWith("/freight-forward")
  );
  const [importOpen, setImportOpen] = useState(pathname.startsWith("/import"));

  // Firebase Auth gate. The profile is cached in sessionStorage("user") for the
  // pages that read it; it is shown immediately when it matches the restored
  // login and is then kept live (role / module changes apply without re-login).
  useEffect(() => {
    let active = true;
    let stopProfile: (() => void) | null = null;

    const stopAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      stopProfile?.();
      stopProfile = null;
      if (!firebaseUser) {
        sessionStorage.removeItem("user");
        if (active) router.replace("/login");
        return;
      }
      try {
        const cached = readSessionProfile();
        const { claims } = await firebaseUser.getIdTokenResult();
        let profile = cached;
        if (!cached?.id || cached.id !== claims.userId) {
          profile = await loadSessionProfile(firebaseUser);
          storeSessionProfile(profile);
        }
        if (!active || !profile) return;
        setUser(profile as ReturnType<typeof parseImportSessionUser>);
        setReady(true);

        let lastRole = profile.role;
        stopProfile = watchSessionProfile(String(profile.id), (next) => {
          if (!next) {
            void logout();
            return;
          }
          storeSessionProfile(next);
          setUser(next as ReturnType<typeof parseImportSessionUser>);
          if (next.role !== lastRole) {
            lastRole = next.role;
            void firebaseUser.getIdToken(true); // pick up the new role in security rules
          }
        });
      } catch {
        await logout();
        if (active) router.replace("/login");
      }
    });

    return () => {
      active = false;
      stopAuth();
      stopProfile?.();
    };
  }, [router]);

  useEffect(() => {
    setMobileOpen(false);
    if (pathname.startsWith("/operations")) {
      setOperationsOpen(true);
    }
    if (pathname.startsWith("/freight-forward")) {
      setFreightOpen(true);
    }
    if (pathname.startsWith("/import")) {
      setImportOpen(true);
    }
  }, [pathname]);

  // Opening an unassigned Import section by URL → first assigned section.
  useEffect(() => {
    if (!ready || !pathname.startsWith("/import/")) return;
    const current = IMPORT_SUB.find(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    );
    if (!current || canSeeImportItem(user, current.module)) return;
    const first = IMPORT_SUB.find((item) => canSeeImportItem(user, item.module));
    router.replace(first?.href ?? "/");
  }, [ready, pathname, user, router]);

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  if (!ready) return <PageLoader label="Opening V-Unit Operations…" />;

  const isAdmin = user?.role === "admin";
  const isOperationsActive = pathname.startsWith("/operations");
  const isFreightActive = pathname.startsWith("/freight-forward");
  const isImportActive = pathname.startsWith("/import");
  const freightSubItems = FREIGHT_FORWARD_SUB.filter(
    (item) =>
      (!item.adminOnly || isAdmin) &&
      hasAppModuleAccess(user, item.module)
  );
  const operationsSubItems = OPERATIONS_SUB.filter((item) =>
    hasAppModuleAccess(user, item.module)
  );
  const showKyc = hasAppModuleAccess(user, "kyc");
  const showExport = hasAppModuleAccess(user, "export");
  const showNotepad = hasAppModuleAccess(user, "notepad");
  const importSubItems = IMPORT_SUB.filter((item) => canSeeImportItem(user, item.module));
  const showImport = importSubItems.length > 0;

  const itemClass = (active: boolean) =>
    `flex items-center text-xs font-medium transition-colors duration-200 ${
      collapsed ? "justify-center rounded-[10px] p-2.5" : "gap-2.5 rounded-[10px] px-3 py-2.5"
    } ${
      active
        ? "bg-[#2563eb] font-semibold text-white"
        : "text-[#c3d1e2] hover:bg-white/10 hover:text-white"
    }`;

  const navLink = (href: string, label: string, Icon: LucideIcon) => {
    const active = pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link
        key={href}
        href={href}
        title={collapsed ? label : undefined}
        aria-current={active ? "page" : undefined}
        className={itemClass(active)}
      >
        <LinkIcon icon={Icon} size={17} />
        <span className={collapsed ? "sr-only" : ""}>{label}</span>
      </Link>
    );
  };

  const navGroup = ({
    label,
    icon: Icon,
    active,
    open,
    onToggle,
    items,
  }: {
    label: string;
    icon: LucideIcon;
    active: boolean;
    open: boolean;
    onToggle: () => void;
    items: readonly { href: string; label: string; icon: LucideIcon; enabled?: boolean }[];
  }) =>
    items.length === 0 ? null : (
      <div key={label}>
        <button
          type="button"
          title={collapsed ? label : undefined}
          aria-expanded={collapsed ? undefined : open}
          // The narrow menu has no room for sub-items: open the first one.
          onClick={() => (collapsed ? router.push(items[0].href) : onToggle())}
          className={`w-full ${
            collapsed
              ? itemClass(active)
              : `flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-xs font-semibold transition-colors hover:bg-white/10 hover:text-white ${
                  active ? "text-white" : "text-[#c3d1e2]"
                }`
          }`}
        >
          <Icon size={17} />
          <span className={collapsed ? "sr-only" : "flex-1 text-left"}>{label}</span>
          {!collapsed && (
            <ChevronDown
              size={14}
              className={`shrink-0 opacity-70 transition-transform duration-200 ${
                open ? "rotate-180" : ""
              }`}
            />
          )}
        </button>
        {!collapsed && open && (
          <div className="mb-1 ml-5 mt-0.5 space-y-0.5 border-l border-navy-line pl-2">
            {items.map(({ href, label: itemLabel, icon: ItemIcon, enabled = true }) => {
              const current = pathname === href;
              return enabled ? (
                <Link
                  key={href}
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                    current
                      ? "bg-[#2563eb] font-semibold text-white"
                      : "font-medium text-[#c3d1e2] hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <LinkIcon icon={ItemIcon} size={15} strokeWidth={current ? 2.5 : 2} />
                  <span>{itemLabel}</span>
                </Link>
              ) : (
                <div
                  key={href}
                  title="Coming soon"
                  className="flex cursor-not-allowed items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#6f87a6]"
                >
                  <ItemIcon size={15} />
                  <span>{itemLabel}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );

  const username = String(user?.username ?? "");
  const sidebar = (
    <div className="flex h-full flex-col text-[#c3d1e2]">
      <div
        className={`flex shrink-0 items-center border-b border-navy-line p-4 ${
          collapsed ? "flex-col gap-3" : "justify-between gap-2"
        }`}
      >
        <Link href="/home" className="flex min-w-0 items-center gap-2.5" title="Home">
          <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/v-unit-logo.svg" alt="V Unit Logistics" className="block h-7 w-7" />
            <SantaCap className="-left-2.5 -top-3 h-7 w-7" />
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold text-white">V-Unit</span>
              <span className="block text-[12px] text-[#9fb3ca]">Operations</span>
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Widen menu" : "Narrow menu"}
          title={collapsed ? "Widen menu" : "Narrow menu"}
          className="hidden rounded-lg p-1.5 text-[#9fb3ca] transition-colors hover:bg-white/10 hover:text-white md:block"
        >
          <Menu size={17} />
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-3 [scrollbar-color:var(--color-navy-line)_transparent]">
        {navLink("/home", "Home", House)}
        {navGroup({
          label: "Operations",
          icon: ClipboardList,
          active: isOperationsActive,
          open: operationsOpen,
          onToggle: () => setOperationsOpen((value) => !value),
          items: operationsSubItems,
        })}
        {navGroup({
          label: "Freight Forward",
          icon: Ship,
          active: isFreightActive,
          open: freightOpen,
          onToggle: () => setFreightOpen((value) => !value),
          items: freightSubItems,
        })}
        {showImport &&
          navGroup({
            label: "Import",
            icon: PackageOpen,
            active: isImportActive,
            open: importOpen,
            onToggle: () => setImportOpen((value) => !value),
            items: importSubItems,
          })}
        {showExport && navLink("/export", "Export", ArrowUpFromLine)}
        {showKyc && navLink("/kyc", "KYC", ShieldCheck)}
        {isAdmin && navLink("/users", "Users", Users)}
        {showNotepad && navLink("/notepad", "Notepad", StickyNote)}
      </nav>

      <div
        className={`flex shrink-0 items-center border-t border-navy-line p-3 ${
          collapsed ? "flex-col gap-2" : "gap-2.5"
        }`}
      >
        <span
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f97316] text-xs font-bold uppercase text-white"
        >
          {username.slice(0, 2) || "U"}
        </span>
        {!collapsed && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-white">{username}</span>
            <span className="block text-[12px] capitalize text-[#9fb3ca]">{user?.role || "User"}</span>
          </span>
        )}
        <button
          type="button"
          onClick={handleLogout}
          title="Logout"
          aria-label="Logout"
          className="rounded-lg p-2 text-[#c3d1e2] transition-colors hover:bg-white/10 hover:text-white"
        >
          <LogOut size={17} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      <aside
        className={`hidden h-screen shrink-0 flex-col overflow-hidden bg-navy transition-all duration-300 md:flex ${
          collapsed ? "w-[72px]" : "w-[248px]"
        }`}
      >
        {sidebar}
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 animate-fade-in bg-navy/40 backdrop-blur-[2px] md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-screen w-[260px] flex-col overflow-hidden bg-navy shadow-2xl transition-transform duration-300 md:hidden ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {sidebar}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <AppUpdateBanner />
        {IS_DEV_DB && (
          <div className="shrink-0 bg-amber-400 px-4 py-1 text-center text-[12px] font-semibold text-amber-950">
            DEV DATA — reading and writing dev_ collections, not live data
          </div>
        )}
        <header className="flex shrink-0 items-center gap-3 bg-navy px-4 py-3 md:hidden">
          <button
            onClick={() => setMobileOpen((v) => !v)}
            className="rounded-lg border border-navy-line p-1.5 text-white transition-colors hover:bg-white/10"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
          >
            {mobileOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
          <span className="text-sm font-semibold text-white">V-Unit Operations</span>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          <div key={pathname} className="animate-page-in">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
