"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ConfirmationResult, RecaptchaVerifier } from "firebase/auth";
import type { DocumentData } from "firebase/firestore";
import {
  confirmPasswordResetOtp,
  createOtpVerifier,
  sendPasswordResetOtp,
  setNewPassword,
} from "@/lib/auth";
import { formatMobile, normalizeMobile } from "@/lib/mobile";
import { BusyLabel } from "@/components/shared/Loader";

const inputClass =
  "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary-light";
const buttonClass =
  "mt-1 flex w-full items-center justify-center rounded-xl bg-primary py-2.5 text-xs font-medium text-white transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60";

type Step = "identify" | "otp" | "password";

/**
 * Forgot password: username + registered mobile → "I'm not a robot" → SMS OTP
 * → new password. On success the user is signed in and `onDone` receives
 * their profile.
 */
export default function ForgotPasswordPanel({
  initialUsername,
  onCancel,
  onDone,
}: {
  initialUsername: string;
  onCancel: () => void;
  onDone: (profile: DocumentData) => void;
}) {
  const [step, setStep] = useState<Step>("identify");
  const [username, setUsername] = useState(initialUsername);
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [profile, setProfile] = useState<DocumentData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Visible reCAPTCHA checkbox, required by Firebase before an SMS is sent.
  // A fresh widget is built each time the first step is shown (or after a failure).
  const recaptchaHost = useRef<HTMLDivElement | null>(null);
  const verifierRef = useRef<RecaptchaVerifier | null>(null);
  const [recaptchaRound, setRecaptchaRound] = useState(0);
  const [robotChecked, setRobotChecked] = useState(false);

  useEffect(() => {
    if (step !== "identify" || !recaptchaHost.current) return;
    const element = document.createElement("div");
    recaptchaHost.current.appendChild(element);
    const verifier = createOtpVerifier(element, {
      onSolved: () => setRobotChecked(true),
      onExpired: () => setRobotChecked(false),
    });
    verifierRef.current = verifier;
    verifier.render().catch((err) => {
      console.error("[password reset] reCAPTCHA failed to load", err);
      setError("Could not load the security check. Check your internet and reload the page.");
    });
    return () => {
      verifier.clear();
      element.remove();
      if (verifierRef.current === verifier) verifierRef.current = null;
      setRobotChecked(false);
    };
  }, [step, recaptchaRound]);

  const run = async (action: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = (event: FormEvent) => {
    event.preventDefault();
    const verifier = verifierRef.current;
    if (!verifier || !robotChecked) {
      setError("Tick \"I'm not a robot\" first.");
      return;
    }
    void run(async () => {
      try {
        setConfirmation(await sendPasswordResetOtp(username, mobile, verifier));
      } catch (err) {
        setRecaptchaRound((round) => round + 1); // each check works once; show a new one
        throw err;
      }
      setCode("");
      setStep("otp");
    });
  };

  const verifyOtp = (event: FormEvent) => {
    event.preventDefault();
    if (!confirmation) return;
    void run(async () => {
      setProfile(await confirmPasswordResetOtp(confirmation, code));
      setStep("password");
    });
  };

  const savePassword = (event: FormEvent) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    void run(async () => {
      await setNewPassword(password);
      if (profile) onDone(profile);
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-base font-bold text-zinc-900">Reset password</h2>
        <p className="mt-1 text-[12px] text-zinc-500">
          {step === "identify" &&
            "Enter your username and the mobile number registered by your admin. We'll send an OTP by SMS."}
          {step === "otp" && `Enter the 6-digit OTP sent to ${formatMobile(normalizeMobile(mobile))}.`}
          {step === "password" && "OTP verified. Choose a new password."}
        </p>
      </div>

      {step === "identify" && (
        <form onSubmit={sendOtp} className="flex flex-col gap-3" noValidate>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username"
            autoComplete="username"
            className={inputClass}
          />
          <input
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder="Mobile number (e.g. 98765 43210)"
            inputMode="tel"
            autoComplete="tel"
            className={inputClass}
          />
          <div ref={recaptchaHost} className="flex min-h-[78px] justify-center" />
          <button type="submit" disabled={busy || !robotChecked} className={buttonClass}>
            {busy ? <BusyLabel>Sending OTP...</BusyLabel> : "Send OTP"}
          </button>
        </form>
      )}

      {step === "otp" && (
        <form onSubmit={verifyOtp} className="flex flex-col gap-3" noValidate>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="6-digit OTP"
            inputMode="numeric"
            autoComplete="one-time-code"
            className={`${inputClass} tracking-[0.4em]`}
          />
          <button type="submit" disabled={busy || code.length !== 6} className={buttonClass}>
            {busy ? <BusyLabel>Verifying...</BusyLabel> : "Verify OTP"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError("");
              setStep("identify");
            }}
            className="text-[12px] text-zinc-500 underline-offset-2 hover:text-zinc-800 hover:underline disabled:opacity-50"
          >
            Didn&apos;t get it? Go back and send again
          </button>
        </form>
      )}

      {step === "password" && (
        <form onSubmit={savePassword} className="flex flex-col gap-3" noValidate>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="New password (min. 6 characters)"
            autoComplete="new-password"
            className={inputClass}
          />
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
            autoComplete="new-password"
            className={inputClass}
          />
          <button type="submit" disabled={busy} className={buttonClass}>
            {busy ? <BusyLabel>Saving...</BusyLabel> : "Save password & sign in"}
          </button>
        </form>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2">
          <p className="text-xs text-red-600">{error}</p>
        </div>
      )}

      {step !== "password" && (
        <button
          type="button"
          onClick={onCancel}
          className="text-[12px] text-zinc-500 underline-offset-2 hover:text-zinc-800 hover:underline"
        >
          Back to sign in
        </button>
      )}
    </div>
  );
}
