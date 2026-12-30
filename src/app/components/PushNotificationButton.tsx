import { useEffect, useState } from "react";
import {
  getWebPushStatus,
  isWebPushSupported,
  registerWebPushForCurrentUser,
  verifyWebPushSubscription,
  type RivoWebAppId,
} from "../../lib/webPushNotifications";

type UiState = "checking" | "enabled" | "prompt" | "denied" | "error";

export function PushNotificationButton({
  appId,
  className = "fixed bottom-4 right-4 z-[120]",
}: {
  appId: RivoWebAppId;
  className?: string;
}) {
  const [state, setState] = useState<UiState>(() => {
    const status = getWebPushStatus(appId);
    if (status === "enabled") return "enabled";
    if (status === "denied") return "denied";
    if (status === "needs_sync") return "checking";
    return "prompt";
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showEnabledBadge, setShowEnabledBadge] = useState(false);
  const [dismissedDenied, setDismissedDenied] = useState(false);

  // Sync automatically if browser permission is already granted (e.g. after refresh
  // or when permission was granted earlier without a persisted backend token).
  useEffect(() => {
    if (!isWebPushSupported()) return;

    let cancelled = false;
    const syncExistingPermission = async () => {
      const status = getWebPushStatus(appId);
      if (status === "denied") {
        if (!cancelled) {
          setState("denied");
          setMessage("Notifications are blocked in your browser settings. Allow them to receive live alerts.");
        }
        return;
      }

      if (status === "enabled") {
        const verified = await verifyWebPushSubscription(appId);
        if (cancelled) return;
        if (verified) {
          setState("enabled");
          return;
        }
      }

      if (status === "needs_sync" || status === "enabled") {
        try {
          const ok = await registerWebPushForCurrentUser(appId);
          if (cancelled) return;
          if (ok) {
            setState("enabled");
            setMessage("");
          } else {
            setState("prompt");
          }
        } catch (error) {
          if (cancelled) return;
          setState("error");
          setMessage(
            error instanceof Error ? error.message : "Could not sync notifications. Please retry."
          );
        }
      } else {
        if (!cancelled) setState("prompt");
      }
    };

    void syncExistingPermission();
    return () => {
      cancelled = true;
    };
  }, [appId]);

  useEffect(() => {
    if (!showEnabledBadge) return;
    const timer = window.setTimeout(() => setShowEnabledBadge(false), 3500);
    return () => window.clearTimeout(timer);
  }, [showEnabledBadge]);

  if (!isWebPushSupported()) return null;
  if (state === "enabled" && !showEnabledBadge) return null;
  if (state === "denied" && dismissedDenied) return null;

  const enable = async () => {
    setBusy(true);
    setMessage("");
    try {
      const ok = await registerWebPushForCurrentUser(appId);
      if (ok) {
        setState("enabled");
        setShowEnabledBadge(true);
        setMessage("Notifications Enabled");
      } else if (Notification.permission === "denied") {
        setState("denied");
        setMessage("Notifications are blocked in your browser settings. Allow them to receive live alerts.");
      } else {
        setState("prompt");
        setMessage("Permission was not granted.");
      }
    } catch (error) {
      setState("error");
      setMessage(
        error instanceof Error ? error.message : "Unable to enable notifications. Please retry."
      );
    } finally {
      setBusy(false);
    }
  };

  if (state === "enabled" && showEnabledBadge) {
    return (
      <div
        role="status"
        className={`${className} flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 shadow-lg`}
      >
        <span aria-hidden="true">✓</span>
        <span>Notifications Enabled</span>
      </div>
    );
  }

  if (state === "denied") {
    return (
      <div
        role="alert"
        className={`${className} flex max-w-[min(92vw,24rem)] items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800 shadow-lg`}
      >
        <span className="flex-1 leading-snug">{message || "Notifications are blocked in your browser settings."}</span>
        <button
          type="button"
          onClick={() => setDismissedDenied(true)}
          aria-label="Dismiss notification message"
          className="px-1 font-bold text-amber-700 hover:text-amber-900"
        >
          ×
        </button>
      </div>
    );
  }

  return (
    <div className={`${className} flex max-w-[min(92vw,24rem)] flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-white p-2 shadow-lg`}>
      <button
        type="button"
        onClick={() => void enable()}
        disabled={busy || state === "checking"}
        className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
      >
        {busy
          ? "Enabling…"
          : state === "checking"
            ? "Checking…"
            : state === "error"
              ? "Retry notifications"
              : "Enable Notifications"}
      </button>
      {message && (
        <span
          role="status"
          className={`max-w-52 text-[11px] leading-snug ${state === "error" ? "text-red-600" : "text-slate-600"}`}
        >
          {message}
        </span>
      )}
    </div>
  );
}
