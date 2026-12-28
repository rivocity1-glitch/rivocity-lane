import { supabase } from "./supabase";

export type RivoWebAppId = "vendor" | "admin" | "lane";

type RivoMessagingClient = {
  isSupported: boolean;
  projectId?: string;
  onRegistered: (callback: (fid: string) => void) => () => void;
  onUnregistered: (callback: (fid: string) => void) => () => void;
  onMessage: (callback: (payload: any) => void) => () => void;
  register: (options: { vapidKey: string; serviceWorkerRegistration: ServiceWorkerRegistration }) => Promise<void>;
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

let foregroundMessageUnsubscribe: (() => void) | null = null;
let registrationSubscription: (() => void) | null = null;
let unregistrationSubscription: (() => void) | null = null;
let activeRegistrationKey: string | null = null;
let pendingFidResolve: ((fid: string) => void) | null = null;
let pendingFidReject: ((error: Error) => void) | null = null;
let pendingFidTimer: number | null = null;
let registrationPromise: Promise<boolean> | null = null;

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
  await window.RivoFirebaseMessagingReady;
  const client = window.RivoFirebaseMessaging;
  const config = window.RIVOCITY_FIREBASE_CONFIG;
  const vapidKey = getVapidPublicKey();

  if (!client?.isSupported) {
    throw new Error("Firebase Web Messaging is not configured or is unsupported in this browser.");
  }
  if (!config?.apiKey || config.apiKey.startsWith("REPLACE_")
      || !config.messagingSenderId || config.messagingSenderId.startsWith("REPLACE_")
      || !config.appId || config.appId.startsWith("REPLACE_")
      || !vapidKey) {
    throw new Error("Firebase Web Messaging is not configured. Set VITE_FIREBASE_VAPID_KEY and the Firebase Web App config.");
  }
  if (client.projectId !== config.projectId) {
    throw new Error("Firebase Messaging initialized with a different project than this application.");
  }
  return client;
}

async function persistFid(fid: string, appId: RivoWebAppId, authUserId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id || session.user.id !== authUserId) {
    throw new Error("The active session changed before the Firebase Installation ID could be saved.");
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
  }
}

export function isWebPushEnabled(appId: RivoWebAppId): boolean {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  return Notification.permission === "granted" && Boolean(localStorage.getItem(fidStorageKey(appId)));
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
  registration: ServiceWorkerRegistration,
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

    const isHighPriority = data.priority === "high";
    const options: NotificationOptions = {
      body,
      icon: "/pwa-icon.svg",
      badge: "/pwa-icon.svg",
      tag: notificationTag,
      requireInteraction: isHighPriority,
      silent: false,
      data: { action_url: actionUrl },
    };

    // Prefer ServiceWorkerRegistration.showNotification so foreground notifications
    // work reliably on both desktop browsers and Android Chrome PWAs.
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

async function performWebPushRegistration(appId: RivoWebAppId): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)
      || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("This browser does not support Web Push.");
  }

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.user?.id) throw new Error("Sign in before enabling notifications.");

  const authUserId = session.user.id;
  const registrationKey = `${authUserId}:${appId}`;
  const messaging = await getFirebaseMessaging();

  let permission = Notification.permission;
  if (permission !== "granted") permission = await Notification.requestPermission();
  if (permission !== "granted") return false;

  const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  await navigator.serviceWorker.ready;

  const existingFid = localStorage.getItem(fidStorageKey(appId));
  const needsListener = activeRegistrationKey !== registrationKey;

  if (needsListener) {
    registrationSubscription?.();
    unregistrationSubscription?.();
    activeRegistrationKey = registrationKey;

    registrationSubscription = messaging.onRegistered((fid) => {
      void persistFid(fid, appId, authUserId).then(() => {
        pendingFidResolve?.(fid);
        clearPendingFidWait();
      }).catch((error: unknown) => {
        const registrationError = error instanceof Error ? error : new Error("Unable to save Firebase Installation ID.");
        pendingFidReject?.(registrationError);
        clearPendingFidWait();
      });
    });

    unregistrationSubscription = messaging.onUnregistered((fid) => {
      void removeFid(fid, appId);
    });
  }

  const shouldWaitForFid = needsListener || !existingFid;
  const fidPromise = shouldWaitForFid
    ? new Promise<string>((resolve, reject) => {
        pendingFidResolve = resolve;
        pendingFidReject = reject;
        pendingFidTimer = window.setTimeout(() => {
          clearPendingFidWait();
          if (localStorage.getItem(fidStorageKey(appId))) {
            resolve(localStorage.getItem(fidStorageKey(appId))!);
            return;
          }
          reject(new Error("Firebase registration did not return an installation ID within 20 seconds. Check Firebase project/VAPID configuration and browser network errors."));
        }, 20000);
      })
    : null;

  try {
    await messaging.register({
      vapidKey: getVapidPublicKey(),
      serviceWorkerRegistration: registration,
    });
    if (fidPromise) await fidPromise;
  } catch (error) {
    clearPendingFidWait();
    throw error;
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
