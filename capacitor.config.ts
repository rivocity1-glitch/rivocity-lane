import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.rivocity.picker",
  appName: "RivoCity Lane",
  webDir: "dist",
  android: {
    allowMixedContent: false,
  },
};

export default config;
