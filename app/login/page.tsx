"use client";

import { useEffect, useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { loginWithCredentials, storeSessionProfile, waitForAuthUser } from "@/lib/auth";
import { IS_DEV_DB } from "@/lib/firebaseEnv";
import ForgotPasswordPanel from "@/components/auth/ForgotPasswordPanel";

export default function LoginPage() {
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [resetting, setResetting] = useState(false);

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

    setLoading(false);

    if (result.success) {
      if (result.user) storeSessionProfile(result.user);
      router.push("/freight-forward");
    } else {
      setError(result.error ?? "Login failed.");
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-zinc-50 via-zinc-100 to-zinc-200 px-4">
      <div className="absolute top-0 left-0 h-72 w-72 rounded-full bg-zinc-300/30 blur-3xl" />
      <div className="absolute bottom-0 right-0 h-96 w-96 rounded-full bg-zinc-400/20 blur-3xl" />

      <div className="relative w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-2xl bg-white p-3 shadow-sm ring-1 ring-zinc-200/80">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/v-unit-logo.svg"
              alt="V Unit Logistics"
              width={48}
              height={48}
              className="h-12 w-12"
            />
          </div>

          <h1 className="mt-4 text-xl font-semibold text-zinc-900">Welcome Back</h1>
          <p className="mt-1 text-xs text-zinc-500">Sign in to access V-Unit Operations</p>
          {IS_DEV_DB && (
            <p className="mt-3 inline-block rounded-full bg-amber-400 px-3 py-1 text-[11px] font-semibold text-amber-950">
              DEV DATA — signing in against dev_users
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-zinc-200/80 bg-white/90 p-6 shadow-sm backdrop-blur-xl">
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
              <label htmlFor="username" className="mb-1 block text-xs font-medium text-zinc-600">
                Username
              </label>
              <input
                id="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-zinc-900 focus:ring-2 focus:ring-zinc-200"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1 block text-xs font-medium text-zinc-600">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2.5 pr-12 text-xs text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-zinc-900 focus:ring-2 focus:ring-zinc-200"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-zinc-500 hover:text-zinc-700"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <div className="-mt-2 text-right">
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setResetting(true);
                }}
                className="text-[11px] text-zinc-500 underline-offset-2 hover:text-zinc-800 hover:underline"
              >
                Forgot password?
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2">
                <p className="text-xs text-red-600">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-1 flex w-full items-center justify-center rounded-xl bg-zinc-900 py-2.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <div className="flex items-center gap-2">
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                      className="opacity-25"
                    />
                    <path
                      fill="currentColor"
                      className="opacity-75"
                      d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                    />
                  </svg>
                  Signing In...
                </div>
              ) : (
                "Sign In"
              )}
            </button>
          </form>
          )}
        </div>
      </div>
    </main>
  );
}
