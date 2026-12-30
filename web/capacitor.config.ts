import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android packaging for the bundled File to PDF Studio export.
 *
 * The web app is fully bundled from `out/` - this is not a remote-URL WebView.
 * The production Render deployment keeps its own `/static/studio_app` asset
 * prefix; Capacitor builds use the local bundle instead.
 */
const config: CapacitorConfig = {
  appId: "com.fileora.studio",
  appName: "File to PDF",
  webDir: "out",
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: "https",
  },
  plugins: {
    // Native HTTP avoids browser CORS for the cross-origin Render API while
    // keeping the exact-origin policy on the Flask side for browser clients.
    CapacitorHttp: { enabled: true },
    SplashScreen: {
      launchShowDuration: 800,
      launchAutoHide: true,
      backgroundColor: "#E9E4E6",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: "LIGHT",
      backgroundColor: "#E9E4E6",
    },
    Keyboard: {
      resizeOnFullScreen: true,
    },
  },
};

export default config;
