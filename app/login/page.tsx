"use client";

import { useEffect, useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { loginWithCredentials, storeSessionProfile, waitForAuthUser } from "@/lib/auth";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import ForgotPasswordPanel from "@/components/auth/ForgotPasswordPanel";
import SantaCap from "@/components/shared/SantaCap";
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck, User } from "lucide-react";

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
      if (active && user) router.replace("/home");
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
      router.push("/home");
    } else {
      setLoading(false);
      setError(result.error ?? "Login failed.");
    }
  }

  const inputClass =
    "w-full rounded-[10px] border border-zinc-300 bg-white py-3 pl-10 text-sm text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-primary focus:ring-4 focus:ring-primary-light";

  return (
    <main className="flex h-screen overflow-y-auto bg-white">
      <section className="flex min-h-full w-full flex-col justify-center px-6 py-10 sm:px-12 lg:w-[44%] lg:min-w-[440px]">
        <div className="mx-auto w-full max-w-sm animate-pop-in">
          <div className="mb-9 flex items-center gap-3">
            <span className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-primary-light">
              <SantaCap className="-left-2.5 -top-3 h-8 w-8" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/v-unit-logo.svg" alt="" width={34} height={34} className="h-[34px] w-[34px]" />
            </span>
            <span>
              <span className="block text-base font-bold leading-tight text-zinc-900">V-Unit</span>
              <span className="block text-xs text-zinc-500">Operations</span>
            </span>
          </div>
          <h1 className="text-[28px] font-bold tracking-tight text-zinc-900">
            {resetting ? "Account recovery" : "Welcome back"}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-500">
            {resetting
              ? "Verify it's you to set a new password."
              : "Log in to see today's shipments."}
          </p>
          {IS_DEV_DB && (
            <p className="mt-3 inline-block rounded-full bg-amber-400 px-3 py-1 text-[12px] font-semibold text-amber-950">
              DEV DATA — signing in against dev_users
            </p>
          )}

          <div className="mt-7">
            {resetting ? (
              <ForgotPasswordPanel
                initialUsername={username.trim()}
                onCancel={() => setResetting(false)}
                onDone={(profile) => {
                  storeSessionProfile(profile);
                  router.push("/home");
                }}
              />
            ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              <div>
                <label htmlFor="username" className="mb-1.5 block text-xs font-semibold text-zinc-800">
                  Username
                </label>
                <div className="relative">
                  <User size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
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
                  <label htmlFor="password" className="block text-xs font-semibold text-zinc-800">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError("");
                      setResetting(true);
                    }}
                    className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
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
                  <p className="mt-1.5 text-[12px] text-amber-700">Caps Lock is on.</p>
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
                className="group mt-1 flex w-full items-center justify-center gap-2 rounded-[10px] bg-primary py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
                      <path fill="currentColor" className="opacity-75" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                    </svg>
                    Logging in…
                  </>
                ) : (
                  <>
                    Log in
                    <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </form>
            )}
          </div>

          <p className="mt-8 flex items-center gap-1.5 text-[12px] text-zinc-500">
            <ShieldCheck size={14} />
            Access is managed by your admin
          </p>
        </div>
      </section>

      <section className="relative hidden min-h-full flex-1 overflow-hidden bg-[#bcd9f7] lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/art/login.svg"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-bottom"
        />
        <div className="relative max-w-xl p-12">
          <h2 className="text-[34px] font-bold leading-tight tracking-tight text-navy">
            Every shipment, from arrival to billing
          </h2>
          <p className="mt-3 text-base text-zinc-700">
            Freight Forward and Import work for the V Unit Logistics team, in one place.
          </p>
        </div>
      </section>
    </main>
  );
}
