# Fileora Android app (Capacitor)

Status of the Android conversion in this repository.

## What is ready

- Capacitor 9 packages installed: `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`.
- Android SDK present (`ANDROID_HOME`) and Android Studio installed on the build machine.
- `web/next.config.mjs` already uses `output: "export"`, so `web/out` is a static bundle.
- `web/capacitor.config.ts` with `appId: com.fileora.studio`, `appName: Fileora`, `webDir: out`.

## What is NOT ready yet (must be done before an APK is usable)

1. **API base URL.** The Studio calls `/api/...` and `/login` with relative URLs.
   Inside the WebView the origin is `https://localhost`, so those calls never
   reach Render. Add an `NEXT_PUBLIC_API_BASE` (e.g. `https://<your-render-host>`)
   and route every `fetch`/link through it, or serve the WebView from the Render
   origin (not recommended - the app would need the network for everything).
2. **Cookies / auth in the WebView.** The Flask session cookie is `SameSite=Lax`.
   Cross-origin requests from `https://localhost` to Render need
   `SameSite=None; Secure`, CORS with credentials, and
   `capacitor://localhost`/`https://localhost` in the allowed origins.
   `web/lib/client/serverJobs.ts` and the `/login` flow must use `credentials:
   "include"` against the API host.
3. **Bundled static assets.** `web/out` only contains the Next bundle. The app
   also fetches `/static/assets/...`, `/static/samples/...`, `/static/studio/...`
   (PDF.js worker, Tesseract worker/core/tessdata, pdfjs standard fonts) and the
   WebView has no Flask static server. Copy `fileora/static/{assets,samples,studio}`
   into `web/public/static` before the Android build so they end up in `out/`.
4. **Downloads.** `downloadBlob` uses an `<a download>` click. Android WebView
   does not implement downloads; use `@capacitor/filesystem` + `@capacitor/share`
   (or a download listener in the native shell) for saved results.
5. **File picker.** `<input type="file">` works in modern Android WebView, but
   camera capture needs `@capacitor/camera` and permissions in
   `AndroidManifest.xml` (`READ_MEDIA_IMAGES`, `CAMERA` only when used).
6. **Native plugins.** Splash screen, status bar, keyboard, network detection,
   share and push are not installed yet. Add:
   `npm i @capacitor/splash-screen @capacitor/status-bar @capacitor/keyboard @capacitor/network @capacitor/share @capacitor/filesystem @capacitor/app @capacitor/push-notifications`
   then configure them in `capacitor.config.ts` and `npx cap sync android`.
7. **Android back button / deep links.** Handle with `@capacitor/app`
   (`backButton`, `appUrlOpen`).
8. **Safe areas.** Enable edge-to-edge handling and CSS `env(safe-area-inset-*)`
   (the Studio layout already has mobile breakpoints).

## Commands

```powershell
cd C:\fileora\web

# Render production export (asset prefix stays /static/studio_app)
npm run build

# Android export (must NOT use the /static/studio_app asset prefix)
$env:ANDROID_BUILD="1"; npm run build

npx cap add android          # once - creates web/android
npx cap sync android
npx cap open android         # opens Android Studio

# Debug APK from the CLI
cd android
.\gradlew.bat assembleDebug
# web/android/app/build/outputs/apk/debug/app-debug.apk
```

The Android build needs `assetPrefix` disabled in `next.config.mjs`. Add a flag:

```js
assetPrefix: process.env.ANDROID_BUILD === "1"
  ? undefined
  : process.env.NODE_ENV === "production" ? "/static/studio_app" : undefined,
```

and set `NEXT_PUBLIC_API_BASE` for the Android build. Do not change Render's
environment variables.

## Release build

```powershell
cd C:\fileora\web\android
.\gradlew.bat bundleRelease     # AAB after signing config
```

Signing (keystore never committed):

```powershell
keytool -genkeypair -v -keystore fileora-release.keystore -alias fileora -keyalg RSA -keysize 2048 -validity 10000
```

Put the keystore path and passwords in `android/keystore.properties` (gitignored)
and reference it from `android/app/build.gradle`. Output:
`android/app/build/outputs/bundle/release/app-release.aab`.

## Testing checklist (must be run on a real phone)

- Open the app offline: shell, fonts and tool pages render.
- Add a PDF from Files, run Merge, Split, Extract, Compress, PDF→image,
  Image→PDF, OCR and the AI tools.
- Sign in, upload a secure-server job, download the result.
- Rotate, background/resume, hardware back button, keyboard on option inputs.
- Airplane mode: friendly network error, no crash.

## Not supported in the WebView without native work

- Blob `<a download>` saving (needs Filesystem/Share).
- Cross-origin session cookies unless the backend CORS/SameSite changes are made.
- Server-side tools until the API base is configured and reachable.
- Push notifications until a push provider and plugin are configured.
