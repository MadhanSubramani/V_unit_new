"use client";

import { useEffect, useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { loginWithCredentials, storeSessionProfile, waitForAuthUser } from "@/lib/auth";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import ForgotPasswordPanel from "@/components/auth/ForgotPasswordPanel";
import SantaCap from "@/components/shared/SantaCap";
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck, Ship, User, Workflow, Zap } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  // Already logged in (saved login restored by Firebase) → go straight in.
  useEffect(() => {
    let active = true;
    void waitForAuthUser().then((user) => {
      if (active && user) router.replace("/freight-forward");
    });
    return () => {
      active = false;
    };
  }, [router]);
  


  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (!username.trim() || !password) {
      setError("Please enter both username and password.");
      return;
    }

    setLoading(true);

    const result = await loginWithCredentials(username.trim(), password);

    if (result.success) {
      // Keep the button busy until the next page replaces this one.
      if (result.user) storeSessionProfile(result.user);
      router.push("/freight-forward");
    } else {
      setLoading(false);
      setError(result.error ?? "Login failed.");
    }
  }

  const inputClass =
    "w-full rounded-xl border border-zinc-200 bg-white py-2.5 pl-9 text-xs text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-zinc-900 focus:ring-4 focus:ring-zinc-900/5";

  return (
    <main className="flex min-h-screen bg-zinc-50">
      {/* Brand panel (desktop) */}
      <section className="relative hidden w-[46%] max-w-[640px] flex-col justify-between overflow-hidden bg-zinc-950 p-10 text-white lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />
        <div aria-hidden className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-sky-500/20 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-violet-500/20 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <div className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-white p-2 shadow-lg">
            <SantaCap className="-left-2.5 -top-3 h-7 w-7" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/v-unit-logo.svg" alt="" width={28} height={28} className="h-7 w-7" />
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-400">V-Unit</p>
            <p className="text-sm font-semibold">Operations</p>
          </div>
        </div>

        <div className="relative animate-page-in">
          <h2 className="max-w-md text-3xl font-semibold leading-tight tracking-tight">
            Every shipment, from booking to billing, in one place.
          </h2>
          <p className="mt-3 max-w-md text-sm text-zinc-400">
            Freight forwarding and import workflows for the V Unit Logistics team.
          </p>
          <ul className="mt-8 space-y-4">
            {[
              { icon: Ship, title: "Freight Forward", text: "Shipments, ETA updates and documents" },
              { icon: Workflow, title: "Import workflow", text: "Liner → Z type BE → Transport → T type BE → Accounts" },
              { icon: Zap, title: "Live for the whole team", text: "Changes show up for everyone without reloading" },
            ].map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <Icon size={15} />
                </span>
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-zinc-400">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[11px] text-zinc-500">
          © {new Date().getFullYear()} V Unit Logistics
        </p>
      </section>

      {/* Sign-in panel */}
      <section className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-10">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-sky-200/40 blur-3xl lg:hidden" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-violet-200/40 blur-3xl lg:hidden" />

        <div className="relative w-full max-w-sm animate-pop-in">
          <div className="mb-7">
            <div className="relative mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-zinc-200/80 lg:hidden">
              <SantaCap className="-left-3 -top-3.5 h-9 w-9" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/v-unit-logo.svg" alt="V Unit Logistics" width={36} height={36} className="h-9 w-9" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              {resetting ? "Account recovery" : "Welcome back"}
            </h1>
            <p className="mt-1 text-xs text-zinc-500">
              {resetting
                ? "Verify it's you to set a new password."
                : "Sign in to access V-Unit Operations"}
            </p>
            {IS_DEV_DB && (
              <p className="mt-3 inline-block rounded-full bg-amber-400 px-3 py-1 text-[11px] font-semibold text-amber-950">
                DEV DATA — signing in against dev_users
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-200/80 bg-white/90 p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.12)] backdrop-blur-xl">
            {resetting ? (
              <ForgotPasswordPanel
                initialUsername={username.trim()}
                onCancel={() => setResetting(false)}
                onDone={(profile) => {
                  storeSessionProfile(profile);
                  router.push("/freight-forward");
                }}
              />
            ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              <div>
                <label htmlFor="username" className="mb-1.5 block text-xs font-medium text-zinc-700">
                  Username
                </label>
                <div className="relative">
                  <User size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                  <input
                    id="username"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Enter username"
                    className={`${inputClass} pr-3`}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="password" className="block text-xs font-medium text-zinc-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setResetting(true);
                    }}
                    className="text-[11px] text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                    onBlur={() => setCapsLock(false)}
                    placeholder="Enter password"
                    className={`${inputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    title={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {capsLock && (
                  <p className="mt-1.5 text-[11px] text-amber-700">Caps Lock is on.</p>
                )}
              </div>

              {error && (
                <div role="alert" className="animate-fade-in rounded-xl border border-red-200 bg-red-50 px-3 py-2">
                  <p className="text-xs text-red-600">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="group mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                      <path fill="currentColor" className="opacity-75" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                    </svg>
                    Signing In...
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </form>
            )}
          </div>

          <p className="mt-6 flex items-center justify-center gap-1.5 text-[11px] text-zinc-400">
            <ShieldCheck size={13} />
            Secure sign-in · Access is managed by your admin
          </p>
        </div>
      </section>
    </main>
  );
}
