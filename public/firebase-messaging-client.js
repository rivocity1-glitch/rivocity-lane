window.RivoFirebaseMessagingReady = (async () => {
  try {
    const config = window.RIVOCITY_FIREBASE_CONFIG;
    const validConfig = Boolean(
      config?.apiKey && !String(config.apiKey).startsWith("REPLACE_")
      && config?.messagingSenderId && !String(config.messagingSenderId).startsWith("REPLACE_")
      && config?.appId && !String(config.appId).startsWith("REPLACE_")
    );

    if (!validConfig) {
      window.RivoFirebaseMessaging = { isSupported: false };
      return;
    }

    const { getApp, getApps, initializeApp } = await import("https://www.gstatic.com/firebasejs/12.14.0/firebase-app.js");
    const {
      getMessaging,
      isSupported,
      onMessage,
      onRegistered,
      onUnregistered,
      register,
      unregister,
    } = await import("https://www.gstatic.com/firebasejs/12.14.0/firebase-messaging.js");

    const app = getApps().length ? getApp() : initializeApp(config);
    const supported = await isSupported();
    const messaging = supported ? getMessaging(app) : null;

    window.RivoFirebaseMessaging = messaging ? {
      isSupported: true,
      projectId: app.options.projectId,
      onRegistered: (callback) => onRegistered(messaging, callback),
      onUnregistered: (callback) => onUnregistered(messaging, callback),
      onMessage: (callback) => onMessage(messaging, callback),
      register: (options) => register(messaging, options),
      unregister: () => unregister(messaging),
    } : { isSupported: false };
  } catch (error) {
    console.error("RivoCity Firebase Messaging client initialization failed:", error);
    window.RivoFirebaseMessaging = { isSupported: false };
  }
})();
