self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawActionUrl = event.notification.data?.action_url || "/";
  const parsedActionUrl = new URL(rawActionUrl, self.location.origin);
  const actionUrl = parsedActionUrl.origin === self.location.origin
    ? parsedActionUrl.href
    : self.location.origin;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(actionUrl);
        return;
      }
    }
    await self.clients.openWindow(actionUrl);
  })());
});

importScripts("/firebase-config.js");
importScripts("https://www.gstatic.com/firebasejs/12.14.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.14.0/firebase-messaging-compat.js");

try {
  const config = self.RIVOCITY_FIREBASE_CONFIG;
  if (config?.apiKey && !String(config.apiKey).startsWith("REPLACE_")
      && config?.messagingSenderId && !String(config.messagingSenderId).startsWith("REPLACE_")
      && config?.appId && !String(config.appId).startsWith("REPLACE_")) {
    if (!firebase.apps.length) firebase.initializeApp(config);
    firebase.messaging().onBackgroundMessage((payload) => {
      const data = payload?.data || {};
      const notificationTag = typeof data.notification_id === "string" && data.notification_id
        ? data.notification_id
        : undefined;
      const isHighPriority = data.priority === "high";
      self.registration.showNotification(data.title || "RivoCity", {
        body: data.body || "You have a new notification.",
        icon: "/pwa-icon.svg",
        badge: "/pwa-icon.svg",
        tag: notificationTag,
        requireInteraction: isHighPriority,
        silent: false,
        data: { action_url: data.action_url || "/" }
      });
    });
  }
} catch (error) {
  console.warn("RivoCity FCM service worker initialization failed:", error);
}

const CACHE_NAME = "rivocity-lane-v5";
const SHELL_URLS = ["/", "/manifest.webmanifest", "/pwa-icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith("rivocity-lane-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;

  const requestUrl = new URL(event.request.url);
  const isNavigation = event.request.mode === "navigate";
  const isManifest = requestUrl.pathname === "/manifest.webmanifest";
  if (!isNavigation && !isManifest) return;

  const cacheKey = isNavigation ? "/" : event.request;
  const networkResponse = fetch(event.request).then(async (response) => {
    if (response && response.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(cacheKey, response.clone());
    }
    return response;
  });

  event.respondWith(
    networkResponse.catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(cacheKey)) || Response.error();
    })
  );
});
