import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android packaging for the bundled Fileora Studio export.
 *
 * The web app is fully bundled from `out/` - this is not a remote-URL WebView.
 * The production Render deployment keeps its own `/static/studio_app` asset
 * prefix; Capacitor builds use the local bundle instead.
 */
const config: CapacitorConfig = {
  appId: "com.fileora.studio",
  appName: "Fileora",
  webDir: "out",
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: "https",
  },
};

export default config;
