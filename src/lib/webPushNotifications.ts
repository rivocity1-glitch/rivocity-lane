import { supabase } from "./supabase";

type RivoWebAppId = "vendor" | "admin" | "lane";

declare global {
  interface Window {
    firebase?: any;
    RIVOCITY_FIREBASE_CONFIG?: Record<string, string>;
    RIVOCITY_FIREBASE_VAPID_KEY?: string;
  }
}

let foregroundMessageUnsubscribe: (() => void) | null = null;

function getFirebaseMessaging() {
  const firebase = window.firebase;
  const config = window.RIVOCITY_FIREBASE_CONFIG;
  const vapidKey = window.RIVOCITY_FIREBASE_VAPID_KEY;

  if (!firebase || !config?.apiKey || config.apiKey.startsWith("REPLACE_")
      || !config.messagingSenderId || config.messagingSenderId.startsWith("REPLACE_")
      || !config.appId || config.appId.startsWith("REPLACE_")
      || !vapidKey || vapidKey.startsWith("REPLACE_")) {
    throw new Error("Firebase Web Messaging is not configured. Add the Firebase Web App config and VAPID public key.");
  }

  if (!firebase.apps?.length) firebase.initializeApp(config);
  return firebase.messaging();
}

export async function registerWebPushForCurrentUser(appId: RivoWebAppId): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)
      || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    throw new Error("This browser does not support Web Push.");
  }

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.user?.id) throw new Error("Sign in before enabling notifications.");

  const messaging = getFirebaseMessaging();
  const supported = await window.firebase.messaging.isSupported();
  if (!supported) throw new Error("Firebase Messaging is not supported in this browser.");

  let permission = Notification.permission;
  if (permission !== "granted") permission = await Notification.requestPermission();
  if (permission !== "granted") return false;

  const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  await navigator.serviceWorker.ready;

  const token = await messaging.getToken({
    vapidKey: window.RIVOCITY_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  });
  if (!token) throw new Error("Firebase did not return a Web Push token.");

  const { error: registerError } = await supabase.rpc("register_push_device_token", {
    p_app_id: appId,
    p_platform: "web",
    p_token: token,
    p_device_id: navigator.userAgent.slice(0, 240),
  });
  if (registerError) throw registerError;
  localStorage.setItem(`rivo-fcm-token-${appId}`, token);

  foregroundMessageUnsubscribe?.();
  foregroundMessageUnsubscribe = messaging.onMessage((payload: any) => {
    const data = payload?.data || {};
    const title = data.title || "RivoCity";
    const body = data.body || "You have a new notification.";
    if (Notification.permission !== "granted") return;
    const notification = new Notification(title, {
      body,
      icon: "/pwa-icon.svg",
      data: { action_url: data.action_url || "/" },
    });
    notification.onclick = () => {
      window.focus();
      if (data.action_url) {
        const target = new URL(data.action_url, window.location.origin);
        if (target.origin === window.location.origin) window.location.assign(target.href);
      }
      notification.close();
    };
  });

  return true;
}

export async function unregisterWebPushForCurrentUser(appId: RivoWebAppId): Promise<void> {
  if (typeof window === "undefined" || !("localStorage" in window)) return;
  const token = localStorage.getItem(`rivo-fcm-token-${appId}`);
  if (!token) return;

  const { error } = await supabase.rpc("unregister_push_device_token", {
    p_app_id: appId,
    p_token: token,
  });
  if (error) throw error;
  localStorage.removeItem(`rivo-fcm-token-${appId}`);
}
