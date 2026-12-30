import { supabase } from "./supabase";

export type RivoWebAppId = "vendor" | "admin" | "lane";

export type WebPushStatus =
  | "unsupported"
  | "default"
  | "denied"
  | "enabled"
  | "needs_sync";

type RivoMessagingClient = {
  isSupported: boolean;
  projectId?: string;
  onRegistered: (callback: (fid: string) => void) => () => void;
  onUnregistered: (callback: (fid: string) => void) => () => void;
  onMessage: (callback: (payload: any) => void) => () => void;
  register: (options: {
    vapidKey: string;
    serviceWorkerRegistration: ServiceWorkerRegistration;
  }) => Promise<void>;
  unregister: () => Promise<void>;
};

declare global {
  interface Window {
    RIVOCITY_FIREBASE_CONFIG?: Record<string, string>;
    RIVOCITY_FIREBASE_VAPID_KEY?: string;
    RivoFirebaseMessaging?: RivoMessagingClient;
    RivoFirebaseMessagingReady?: Promise<void>;
  }
}

const fidStorageKey = (appId: RivoWebAppId) => `rivo-fcm-fid-${appId}`;
const fidOwnerStorageKey = (appId: RivoWebAppId) => `rivo-fcm-owner-${appId}`;

let foregroundMessageUnsubscribe: (() => void) | null = null;
let registrationSubscription: (() => void) | null = null;
let unregistrationSubscription: (() => void) | null = null;
let activeRegistrationKey: string | null = null;
let pendingFidResolve: ((fid: string) => void) | null = null;
let pendingFidReject: ((error: Error) => void) | null = null;
let pendingFidTimer: number | null = null;
let registrationPromise: Promise<boolean> | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function clearPendingFidWait(): void {
  if (pendingFidTimer !== null) {
    window.clearTimeout(pendingFidTimer);
    pendingFidTimer = null;
  }
  pendingFidResolve = null;
  pendingFidReject = null;
}

function getSafeSameOriginUrl(rawActionUrl: unknown): string {
  const value = typeof rawActionUrl === "string" && rawActionUrl.trim() ? rawActionUrl.trim() : "/";
  try {
    const target = new URL(value, window.location.origin);
    return target.origin === window.location.origin ? target.href : window.location.origin;
  } catch {
    return window.location.origin;
  }
}

function getVapidPublicKey(): string {
  const envKey = String(import.meta.env.VITE_FIREBASE_VAPID_KEY || "").trim();
  if (envKey && !envKey.startsWith("REPLACE_")) return envKey;
  const legacyKey = String(window.RIVOCITY_FIREBASE_VAPID_KEY || "").trim();
  return legacyKey && !legacyKey.startsWith("REPLACE_") ? legacyKey : "";
}

async function getFirebaseMessaging(): Promise<RivoMessagingClient> {
  if (window.RivoFirebaseMessagingReady) {
    await withTimeout(
      window.RivoFirebaseMessagingReady,
      8000,
      "Firebase Messaging failed to initialize in time. Please retry."
    );
  }
  const client = window.RivoFirebaseMessaging;
  const config = window.RIVOCITY_FIREBASE_CONFIG;
  const vapidKey = getVapidPublicKey();

  if (!client?.isSupported) {
    throw new Error("Push notifications are not supported in this browser or context.");
  }
  if (
    !config?.apiKey || config.apiKey.startsWith("REPLACE_")
    || !config.messagingSenderId || config.messagingSenderId.startsWith("REPLACE_")
    || !config.appId || config.appId.startsWith("REPLACE_")
    || !vapidKey
  ) {
    throw new Error("Push notifications are not configured for this app.");
  }
  if (client.projectId !== config.projectId) {
    throw new Error("Firebase Messaging project mismatch detected.");
  }
  return client;
}

async function persistFid(fid: string, appId: RivoWebAppId, authUserId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id || session.user.id !== authUserId) {
    throw new Error("Your session changed before notifications could finish enabling.");
  }

  const key = fidStorageKey(appId);
  const previousFid = localStorage.getItem(key);
  if (previousFid && previousFid !== fid) {
    const { error: cleanupError } = await supabase.rpc("unregister_push_device_token", {
      p_app_id: appId,
      p_token: previousFid,
    });
    if (cleanupError) {
      console.warn("RivoCity could not remove rotated Firebase installation:", cleanupError.message);
    }
  }

  const { error } = await supabase.rpc("register_push_device_token", {
    p_app_id: appId,
    p_platform: "web",
    p_token: fid,
    p_identifier_type: "fid",
    p_device_id: navigator.userAgent.slice(0, 240),
  });
  if (error) throw error;

  localStorage.setItem(key, fid);
  localStorage.setItem(fidOwnerStorageKey(appId), authUserId);
}

async function removeFid(fid: string, appId: RivoWebAppId): Promise<void> {
  const { error } = await supabase.rpc("unregister_push_device_token", {
    p_app_id: appId,
    p_token: fid,
  });
  if (error) {
    console.warn("RivoCity could not remove an unregistered Firebase installation:", error.message);
  }

  const key = fidStorageKey(appId);
  if (localStorage.getItem(key) === fid) {
    localStorage.removeItem(key);
    localStorage.removeItem(fidOwnerStorageKey(appId));
  }
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined"
    && "Notification" in window
    && "serviceWorker" in navigator
    && "PushManager" in window
  );
}

export function isWebPushEnabled(appId: RivoWebAppId): boolean {
  if (!isWebPushSupported()) return false;
  return Notification.permission === "granted" && Boolean(localStorage.getItem(fidStorageKey(appId)));
}

export function getWebPushStatus(appId: RivoWebAppId): WebPushStatus {
  if (!isWebPushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "default";
  return localStorage.getItem(fidStorageKey(appId)) ? "enabled" : "needs_sync";
}

/**
 * Verifies that the locally cached FID is still active on the backend for the
 * currently authenticated user. Never throws; returns false on mismatch/error.
 */
export async function verifyWebPushSubscription(appId: RivoWebAppId): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== "granted") return false;
  const fid = localStorage.getItem(fidStorageKey(appId));
  if (!fid) return false;

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) return false;
    if (localStorage.getItem(fidOwnerStorageKey(appId)) !== userId) return false;

    const { data, error } = await supabase
      .from("push_device_tokens")
      .select("id")
      .eq("auth_user_id", userId)
      .eq("app_id", appId)
      .eq("token", fid)
      .eq("is_active", true)
      .maybeSingle();

    if (error) return false;
    return Boolean(data?.id);
  } catch {
    return false;
  }
}

export function registerWebPushForCurrentUser(appId: RivoWebAppId): Promise<boolean> {
  if (registrationPromise) return registrationPromise;
  registrationPromise = performWebPushRegistration(appId).finally(() => {
    registrationPromise = null;
  });
  return registrationPromise;
}

async function attachForegroundHandler(
  messaging: RivoMessagingClient,
  registration: ServiceWorkerRegistration
): Promise<void> {
  foregroundMessageUnsubscribe?.();
  foregroundMessageUnsubscribe = messaging.onMessage((payload: any) => {
    if (Notification.permission !== "granted") return;
    const data = payload?.data || {};
    const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : "RivoCity";
    const body = typeof data.body === "string" && data.body.trim() ? data.body.trim() : "You have a new notification.";
    const actionUrl = getSafeSameOriginUrl(data.action_url);
    const notificationTag = typeof data.notification_id === "string" && data.notification_id
      ? data.notification_id
      : undefined;

    // Normal dismissible notification in notification shade — never requireInteraction popup.
    const options: NotificationOptions = {
      body,
      icon: "/pwa-icon.svg",
      badge: "/pwa-icon.svg",
      tag: notificationTag,
      requireInteraction: false,
      silent: false,
      data: { action_url: actionUrl },
    };

    if (registration && "showNotification" in registration) {
      void registration.showNotification(title, options).catch((error) => {
        console.warn("RivoCity foreground service worker notification failed:", error);
      });
      return;
    }

    try {
      const notification = new Notification(title, options);
      notification.onclick = () => {
        window.focus();
        window.location.assign(actionUrl);
        notification.close();
      };
    } catch (error) {
      console.warn("RivoCity foreground notification display failed:", error);
    }
  });
}

async function getActiveServiceWorker(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/sw.js")
    || await navigator.serviceWorker.getRegistration("/");

  const registration = existing
    || await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });

  if (registration.active) {
    return registration;
  }

  return await withTimeout(
    navigator.serviceWorker.ready,
    10000,
    "Service worker did not become ready in time. Please retry."
  );
}

async function performWebPushRegistration(appId: RivoWebAppId): Promise<boolean> {
  if (!isWebPushSupported()) {
    throw new Error("This browser does not support Web Push notifications.");
  }

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.user?.id) throw new Error("Sign in before enabling notifications.");

  const authUserId = session.user.id;
  const registrationKey = `${authUserId}:${appId}`;

  // 1. Check/request browser permission immediately inside the user gesture.
  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") {
    return false;
  }

  // 2. Reuse or register the service worker with a safe timeout.
  const registration = await getActiveServiceWorker();

  // 3. Initialize Firebase Messaging client.
  const messaging = await getFirebaseMessaging();

  // 4. Attach registration listeners BEFORE calling messaging.register()
  //    so no immediate FID callback can ever be missed (which caused the button
  //    to stay stuck on "Enabling..." until a page refresh).
  const cachedFid = localStorage.getItem(fidStorageKey(appId));
  const cachedOwner = localStorage.getItem(fidOwnerStorageKey(appId));
  const hasValidCachedFid = Boolean(cachedFid && cachedOwner === authUserId);
  const needsListener = activeRegistrationKey !== registrationKey;

  if (needsListener) {
    registrationSubscription?.();
    unregistrationSubscription?.();
    activeRegistrationKey = registrationKey;

    registrationSubscription = messaging.onRegistered((fid) => {
      void persistFid(fid, appId, authUserId)
        .then(() => {
          pendingFidResolve?.(fid);
          clearPendingFidWait();
        })
        .catch((error: unknown) => {
          const registrationError =
            error instanceof Error ? error : new Error("Unable to save notification registration.");
          pendingFidReject?.(registrationError);
          clearPendingFidWait();
        });
    });

    unregistrationSubscription = messaging.onUnregistered((fid) => {
      void removeFid(fid, appId);
    });
  }

  // 5. Fast-path: if we already have a verified backend registration for this user,
  //    confirm it is still active and avoid hanging waiting for a duplicate callback.
  if (hasValidCachedFid && (await verifyWebPushSubscription(appId))) {
    await attachForegroundHandler(messaging, registration);
    return true;
  }

  // 6. Wait for Firebase to emit the FID and confirm backend persistence.
  const fidPromise = new Promise<string>((resolve, reject) => {
    pendingFidResolve = resolve;
    pendingFidReject = reject;
    pendingFidTimer = window.setTimeout(() => {
      clearPendingFidWait();
      const latestFid = localStorage.getItem(fidStorageKey(appId));
      const latestOwner = localStorage.getItem(fidOwnerStorageKey(appId));
      if (latestFid && latestOwner === authUserId) {
        resolve(latestFid);
        return;
      }
      reject(
        new Error(
          "Notification registration timed out. Please check your connection and click Retry."
        )
      );
    }, 12000);
  });

  try {
    await withTimeout(
      messaging.register({
        vapidKey: getVapidPublicKey(),
        serviceWorkerRegistration: registration,
      }),
      10000,
      "Push registration request timed out. Please retry."
    );
    await fidPromise;
  } catch (error) {
    clearPendingFidWait();
    throw error;
  }

  // 7. Confirm backend token persistence succeeded before reporting success.
  const confirmed = await verifyWebPushSubscription(appId);
  if (!confirmed) {
    throw new Error("Permission granted, but saving your device subscription failed. Please retry.");
  }

  await attachForegroundHandler(messaging, registration);
  return true;
}

export async function unregisterWebPushForCurrentUser(appId: RivoWebAppId): Promise<void> {
  if (typeof window === "undefined" || !("localStorage" in window)) return;
  const key = fidStorageKey(appId);
  const fid = localStorage.getItem(key);

  try {
    try {
      const messaging = await getFirebaseMessaging();
      await messaging.unregister();
    } catch (error) {
      console.warn("RivoCity Firebase unregister failed:", error);
    }

    if (fid) {
      await removeFid(fid, appId);
    }
  } finally {
    localStorage.removeItem(key);
    localStorage.removeItem(fidOwnerStorageKey(appId));
    clearPendingFidWait();
    foregroundMessageUnsubscribe?.();
    foregroundMessageUnsubscribe = null;
    registrationSubscription?.();
    registrationSubscription = null;
    unregistrationSubscription?.();
    unregistrationSubscription = null;
    activeRegistrationKey = null;
  }
}
