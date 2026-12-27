import React, { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Lock } from "lucide-react";
import { supabase } from "./lib/supabase";

interface ResetPasswordProps {
  onComplete: () => void;
  onRequestNewLink: () => void;
}

type RecoveryState = "checking" | "ready" | "invalid" | "success";

export function ResetPassword({ onComplete, onRequestNewLink }: ResetPasswordProps) {
  const [state, setState] = useState<RecoveryState>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "PASSWORD_RECOVERY" && session) {
        setState("ready");
      }
    });

    const resolveSession = async () => {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));

        const urlError = searchParams.get("error") || hashParams.get("error");
        if (urlError) {
          if (mounted) {
            setError(
              searchParams.get("error_description") ||
                hashParams.get("error_description") ||
                "This password reset link is invalid or has expired. Please request a new link."
            );
            setState("invalid");
          }
          return;
        }

        const code = searchParams.get("code");
        if (code) {
          const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          window.history.replaceState({}, "", window.location.pathname);
          if (exchangeError || !data.session) {
            if (mounted) setState("invalid");
            return;
          }
          if (mounted) setState("ready");
          return;
        }

        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");
        const hashType = hashParams.get("type");
        if (accessToken && refreshToken && hashType === "recovery") {
          const { data, error: sessionError } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          window.history.replaceState({}, "", window.location.pathname);
          if (sessionError || !data.session) {
            if (mounted) setState("invalid");
            return;
          }
          if (mounted) setState("ready");
          return;
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!mounted) return;
        setState((prev) => (prev === "ready" || session ? "ready" : "invalid"));
      } catch {
        if (mounted) setState("invalid");
      }
    };

    void resolveSession();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (loading) return;

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        if (/same password/i.test(updateError.message)) {
          throw new Error("Please choose a new password different from your previous password.");
        }
        if (/session|jwt|expired|not authenticated/i.test(updateError.message)) {
          setState("invalid");
          throw new Error("This password reset link is invalid or has expired. Please request a new link.");
        }
        throw updateError;
      }

      setPassword("");
      setConfirmPassword("");
      await supabase.auth.signOut({ scope: "local" });
      setState("success");
    } catch (err: any) {
      setError(err?.message || "Unable to update your password. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-viewport flex flex-col items-center justify-center bg-slate-50 px-3 py-6 sm:px-4">
      <div className="picker-action-button my-auto w-full max-w-md rounded-2xl border bg-white p-5 shadow-sm sm:p-6">
        <div className="text-2xl font-black text-slate-900">
          RivoCity <span className="text-emerald-600">Picker</span>
        </div>
        <h1 className="mt-2 text-lg font-black text-slate-900">Reset Password</h1>
        <p className="mt-1 text-sm text-slate-500">
          Create a new password for your RivoCity account.
        </p>

        {state === "checking" ? (
          <div className="py-10 text-center text-sm font-semibold text-slate-500">
            Verifying recovery link…
          </div>
        ) : state === "success" ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold">Password Updated</p>
                <p className="mt-1 text-xs leading-5">
                  Your password has been updated successfully. You can now sign in with your Picker ID and new password.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onComplete}
              className="picker-action-button touch-button w-full rounded-xl bg-emerald-600 py-3 font-black text-white hover:bg-emerald-700"
            >
              Back to Sign In
            </button>
          </div>
        ) : state === "invalid" ? (
          <div className="mt-5 space-y-4">
            <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-bold">Link Invalid or Expired</p>
                <p className="mt-1 text-xs leading-5">
                  {error || "This password reset link is invalid or has expired. Please request a new link."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onRequestNewLink}
              className="picker-action-button touch-button w-full rounded-xl bg-emerald-600 py-3 font-black text-white hover:bg-emerald-700"
            >
              Request New Reset Link
            </button>
            <button
              type="button"
              onClick={onComplete}
              className="picker-action-button touch-button flex w-full items-center justify-center gap-1.5 rounded-xl text-sm font-bold text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft size={16} /> Back to Sign In
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error ? (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
              </div>
            ) : null}

            <label className="block text-xs font-bold text-slate-600">
              New Password
              <div className="relative mt-1">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  disabled={loading}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="picker-action-button form-control w-full rounded-xl border pl-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            <label className="block text-xs font-bold text-slate-600">
              Confirm Password
              <div className="relative mt-1">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  required
                  disabled={loading}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm your new password"
                  className="picker-action-button form-control w-full rounded-xl border pl-9 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  aria-label={showConfirm ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showConfirm ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            <p className="text-xs leading-5 text-slate-500">
              Use at least 6 characters. After resetting, sign in using your Picker ID and this new password. (Existing accounts using legacy 4-digit PINs continue to work until reset.)
            </p>

            <button
              type="submit"
              disabled={loading}
              className="picker-action-button touch-button w-full rounded-xl bg-emerald-600 py-3 font-black text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {loading ? "Updating password…" : "Update Password"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
