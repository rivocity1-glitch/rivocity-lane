import { useState } from "react";
import { isWebPushEnabled, registerWebPushForCurrentUser, type RivoWebAppId } from "../../lib/webPushNotifications";

export function PushNotificationButton({
  appId,
  className = "fixed bottom-4 right-4 z-[120]",
}: {
  appId: RivoWebAppId;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(() => isWebPushEnabled(appId));

  if (typeof window === "undefined" || !("Notification" in window)) return null;
  if (enabled) return null;
  if (Notification.permission === "denied" && !message) return null;

  const enable = async () => {
    setBusy(true);
    setMessage("");
    try {
      const ok = await registerWebPushForCurrentUser(appId);
      if (ok) {
        setEnabled(true);
        setMessage("Notifications enabled");
      } else {
        setMessage("Permission was not granted");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to enable notifications");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${className} flex max-w-[min(92vw,22rem)] items-center gap-2 rounded-xl border border-emerald-200 bg-white p-2 shadow-lg`}>
      <button
        type="button"
        onClick={() => void enable()}
        disabled={busy}
        className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
      >
        {busy ? "Enabling…" : "Enable push notifications"}
      </button>
      {message && <span role="status" className="max-w-48 text-[11px] text-slate-600">{message}</span>}
    </div>
  );
}
