import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, CheckCheck, Clock, Info, Package, RefreshCw, Tag, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabase";

type LaneNotification = {
  id: string;
  recipient_id: string;
  recipient_type: string;
  title: string;
  message: string;
  type: string | null;
  is_read: boolean;
  created_at: string;
  action_url: string | null;
};

type Props = {
  profileId: string;
  workerId: string | null;
};

export function Notifications({ profileId, workerId }: Props) {
  const [notifications, setNotifications] = useState<LaneNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const unreadCount = useMemo(
    () => notifications.filter((notification) => !notification.is_read).length,
    [notifications],
  );

  const loadNotifications = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke("lane-notifications", {
        body: { action: "list" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
      setErrorMessage(null);
    } catch (error) {
      console.error("Lane notification inbox failed to load:", error);
      setErrorMessage(error instanceof Error ? error.message : "Unable to load notifications.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
    // The inbox uses the authenticated Edge Function because picker notifications
    // intentionally do not have a direct client-side RLS policy.
    const interval = window.setInterval(() => void loadNotifications(true), 30000);
    return () => window.clearInterval(interval);
  }, [loadNotifications, profileId, workerId]);

  async function runAction(action: "mark_read" | "mark_all_read" | "delete", notificationId?: string) {
    const { data, error } = await supabase.functions.invoke("lane-notifications", {
      body: { action, ...(notificationId ? { notificationId } : {}) },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
  }

  async function markAsRead(notification: LaneNotification) {
    if (notification.is_read) return;
    try {
      await runAction("mark_read", notification.id);
      setNotifications((current) => current.map((item) =>
        item.id === notification.id ? { ...item, is_read: true } : item
      ));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to mark notification as read.");
    }
  }

  async function markAllAsRead() {
    try {
      await runAction("mark_all_read");
      setNotifications((current) => current.map((item) => ({ ...item, is_read: true })));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to mark notifications as read.");
    }
  }

  async function deleteNotification(notificationId: string) {
    try {
      await runAction("delete", notificationId);
      setNotifications((current) => current.filter((item) => item.id !== notificationId));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to delete notification.");
    }
  }

  async function openNotification(notification: LaneNotification) {
    await markAsRead(notification);
    if (!notification.action_url) return;

    try {
      const target = new URL(notification.action_url, window.location.origin);
      if (target.origin === window.location.origin) window.location.assign(target.href);
    } catch {
      // Ignore malformed or external action URLs.
    }
  }

  function formatTime(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Recently";
    return date.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function iconFor(type: string | null) {
    if (type === "picker_assignment") return <Package size={19} className="text-emerald-700" />;
    if (type === "offer" || type === "promo") return <Tag size={19} className="text-amber-700" />;
    return <Info size={19} className="text-sky-700" />;
  }

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-500">Updates for your Picker account</p>
          <h1 className="mt-1 text-2xl font-black text-slate-950">Notifications</h1>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            {unreadCount} unread {unreadCount === 1 ? "notification" : "notifications"}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => void loadNotifications(true)}
            disabled={refreshing || loading}
            aria-label="Refresh notifications"
            className="picker-action-button flex h-10 w-10 items-center justify-center rounded-xl border bg-white text-slate-700 disabled:opacity-50"
          >
            <RefreshCw size={17} className={refreshing ? "animate-spin" : ""} />
          </button>
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => void markAllAsRead()}
              className="picker-action-button flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-black text-white"
            >
              <CheckCheck size={15} /> Read all
            </button>
          ) : null}
        </div>
      </div>

      {errorMessage ? (
        <div role="alert" className="picker-action-button break-words rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMessage}
          <button type="button" onClick={() => void loadNotifications(true)} className="ml-2 font-bold underline">Retry</button>
        </div>
      ) : null}

      {loading ? (
        <div className="picker-action-button rounded-2xl border bg-white p-8 text-center text-sm font-semibold text-slate-500">
          Loading notifications…
        </div>
      ) : notifications.length === 0 ? (
        <div className="picker-action-button rounded-2xl border border-dashed bg-white px-5 py-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <Bell size={27} />
          </div>
          <h2 className="mt-4 font-black text-slate-900">No notifications yet</h2>
          <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
            Picking assignments, order changes and Admin announcements will appear here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((notification) => (
            <article
              key={notification.id}
              className={
                "picker-action-button flex min-w-0 gap-3 rounded-2xl border bg-white p-4 shadow-sm " +
                (!notification.is_read ? "border-emerald-200 bg-emerald-50/30" : "border-slate-200")
              }
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100">
                {iconFor(notification.type)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <h2 className={"break-words text-sm " + (!notification.is_read ? "font-black text-slate-950" : "font-bold text-slate-800")}>
                    {notification.title}
                  </h2>
                  {!notification.is_read ? <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-600" /> : null}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{notification.message}</p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                    <Clock size={12} /> {formatTime(notification.created_at)}
                  </span>
                  <div className="flex items-center gap-3">
                    {notification.action_url ? (
                      <button type="button" onClick={() => void openNotification(notification)} className="text-xs font-black text-emerald-700">
                        View details
                      </button>
                    ) : !notification.is_read ? (
                      <button type="button" onClick={() => void markAsRead(notification)} className="text-xs font-bold text-emerald-700">
                        Mark read
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void deleteNotification(notification.id)}
                      aria-label="Delete notification"
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
