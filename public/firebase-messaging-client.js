import { getApp, getApps, initializeApp } from "https://www.gstatic.com/firebasejs/12.14.0/firebase-app.js";
import {
  getMessaging,
  isSupported,
  onMessage,
  onRegistered,
  register,
  unregister,
} from "https://www.gstatic.com/firebasejs/12.14.0/firebase-messaging.js";

const config = window.RIVOCITY_FIREBASE_CONFIG;
const validConfig = Boolean(
  config?.apiKey && !String(config.apiKey).startsWith("REPLACE_")
  && config?.messagingSenderId && !String(config.messagingSenderId).startsWith("REPLACE_")
  && config?.appId && !String(config.appId).startsWith("REPLACE_")
);

if (validConfig) {
  try {
    const app = getApps().length ? getApp() : initializeApp(config);
    const supported = await isSupported();
    const messaging = supported ? getMessaging(app) : null;

    window.RivoFirebaseMessaging = messaging ? {
      isSupported: true,
      onRegistered: (callback) => onRegistered(messaging, callback),
      onMessage: (callback) => onMessage(messaging, callback),
      register: (options) => register(messaging, options),
      unregister: () => unregister(messaging),
    } : { isSupported: false };
  } catch (error) {
    console.error("RivoCity Firebase Messaging client initialization failed:", error);
    window.RivoFirebaseMessaging = { isSupported: false };
  }
} else {
  window.RivoFirebaseMessaging = { isSupported: false };
}
