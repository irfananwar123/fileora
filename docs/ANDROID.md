# Fileora Android app (native Jetpack Compose)

The Android client in `web/android` is a 100% native Kotlin/Jetpack Compose app
(`com.fileora.studio`). It contains no WebView, no Capacitor runtime and no web
assets: every screen, gesture, transition, card and visualization is native.

## Architecture

- **UI** - Jetpack Compose (Material 3) with the RunAway liquid-glass design
  system in `ui/theme/Theme.kt`: adaptive light (`#EBF0EC`/`#E9ECF2`) and dark
  (`#0A0B0E`) radial mesh backgrounds, blurred organic orbs, translucent glass
  cards with a 1dp specular rim, Space Grotesk / Plus Jakarta Sans typography,
  `tabular-nums` focal numbers and haptic feedback on every interaction.
- **Visualizations** - `ui/components/Visualizations.kt` draws distinct Canvas
  gauges, waveforms, spline curves, stacked sheets and scan matrices per tool.
- **Navigation** - `FileoraViewModel` holds the route and tab state
  (`Boot`, `Login`, `Lock`, `Main`, `History`, `Tool`), the bottom glass pill
  tab bar (`Home`, `Files`, `Vault`, `Plans`, `Profile`) and the full-screen
  `AllToolsBottomSheet` (search, pinned, recent, all 88 tools A-Z, tier pills,
  pin toggles).
- **Activity & insights** - `ui/screens/HistoryScreen.kt` shows real recorded
  runs in a 7-day bar chart, success rate, total runs, output bytes saved,
  local-vs-cloud split and a filterable timeline with preview, share, open and
  run-again actions. Every local and cloud run is persisted as an
  `ActivityEntry` (last 150), and recent activity also appears on Home.
- **Native previews & page UX** - `ui/components/Preview.kt` renders real
  PDF pages (`PdfRenderer` with swipe paging and page navigation), images and
  text in a native glass preview dialog with share/open actions. The same
  thumbnails power file rows, the `PdfPagePicker` page selector for page-based
  tools and the visual `PdfPageOrganizer` (reorder, 90° rotate, remove) used
  by Organize PDF. Result sheets suggest accessible follow-up tools and pass
  the finished local file straight into the next tool without re-uploading.
- **Auth** - `LoginScreen` offers Google One-Tap via Credential Manager,
  Email/Phone OTP bottom sheet, and real email/password sign-in/registration
  fallback. Returning users unlock with BiometricPrompt (`Route.Lock`), and
  guest access uses "Skip / Continue Free".
- **Data** - `data/FileoraRepository.kt` is the single state source; bearer
  tokens live in encrypted storage (`network/TokenStore.kt`, Keystore-backed).
  The API client is `network/FileoraApi.kt`.
- **Offline engine** - `pdf/PdfEngine.kt` runs 59 PDF/image/text/office tools
  on-device with PDFBox Android, `PdfRenderer`/`PdfDocument` and ML Kit OCR,
  including Annotate, Bookmarks, Header & Footer, Permissions, Crop Pages,
  Organize PDF (visual page organizer), Repair & Archive, PDF to EPUB, PDF to
  Social Images, Resume ATS Check (explainable HTML/JSON/TXT report) and PDF
  Link Checker (XLSX). Files never leave the phone in local mode.
- **Hybrid cloud** - server-only tools (and the optional "Secure cloud" mode)
  run through WorkManager (`jobs/ServerSyncWorker.kt`) with multipart upload to
  `/api/jobs`, polling, download, and notification progress. Server copies stay
  until the user taps purge. Purge calls
  `DELETE /api/files/{jobId}/purge` (falling back to `/api/jobs/{jobId}/purge`)
  and verifies the job list shows no remaining copy; `Purge all` calls
  `/api/jobs/purge-all` and re-reads `/api/me/jobs`.
- **Scanner** - `ui/components/ScannerSupport.kt` uses the ML Kit document
  scanner (CameraX capture, edge detection, multi-page, dewarp, filters, PDF
  output) for the `Scan Document` flow and `PdfEngine`'s `scan-enhance` tool.
- **File intents** - `MainActivity` handles `VIEW`, `SEND` and `SEND_MULTIPLE`
  for `application/pdf` and `image/*`, copying shared content into Fileora's
  private inbox and suggesting matching tools.
- **Sharing** - results are exported through a scoped `FileProvider`
  (`${applicationId}.fileprovider`) via the native share sheet / open-with.
- **Private vault** - `vault/VaultCrypto.kt` encrypts files with AES-256-GCM
  using an Android Keystore key; the vault re-locks on backgrounding and uses
  BiometricPrompt to unlock.
- **Ads and plans** - plans are Free $0, Starter $3, Plus $5, Pro $10 and
  Pro Yearly $24 (Admin inherits Pro). Paid/admin accounts are ad-free; free
  users see a non-intrusive AdMob banner above the bottom tab bar. Native
  checkout opens the web pricing page in the system browser (billing is
  server-side), then "Refresh account" syncs the plan via `/api/mobile/auth/me`.

## Build configuration

`web/android/app/build.gradle` reads:

| Property / env var | Purpose | Default |
| --- | --- | --- |
| `FILEORA_API_BASE` | Flask API origin | `https://fileora-backend-4sw7.onrender.com` |
| `FILEORA_GOOGLE_CLIENT_ID` | Google Web client ID for Credential Manager | blank (falls back to email/password) |
| `FILEORA_ADMOB_BANNER_UNIT` | Production AdMob banner unit | blank (Google test unit) |

Toolchain: AGP 9.4.1, Kotlin / Compose compiler 2.4.21, Compose BOM
2026.12.00, compileSdk 37 (minor 1), targetSdk 37, minSdk 26.

## Commands

```powershell
cd C:\fileora\web\android

# Compile Kotlin only
.\gradlew.bat :app:compileDebugKotlin

# Debug APK
.\gradlew.bat :app:assembleDebug
# app\build\outputs\apk\debug\app-debug.apk

# Release AAB (after signing config)
.\gradlew.bat :app:bundleRelease
# app\build\outputs\bundle\release\app-release.aab
```

If Gradle's daemon was started under a different JDK, stop it first and set
`JAVA_HOME` to Android Studio's JBR (which includes `jlink`) before building:

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat --stop
.\gradlew.bat :app:assembleDebug
```

Release signing (keystore never committed):

```powershell
keytool -genkeypair -v -keystore fileora-release.keystore -alias fileora -keyalg RSA -keysize 2048 -validity 10000
```

## Backend endpoints used by the native app

- `POST /api/mobile/auth/login`, `/register`, `/refresh`, `/logout`, `GET /me`
  with Bearer access tokens (already implemented).
- `POST /api/mobile/auth/google` and `/api/mobile/auth/otp/request` +
  `/otp/verify` are planned; when unavailable the app falls back to real
  email/password sign-in and tells the user.
- `POST /api/jobs`, `GET /api/jobs/{id}`, `GET /api/jobs/{id}/download`,
  `DELETE /api/files/{id}/purge` (alias of `/api/jobs/{id}/purge`),
  `POST /api/jobs/purge-all`, `POST /api/files/inspect`, `GET /api/me/jobs`
  and `GET /api/me/stats`, all accepted with the mobile Bearer token.

## Testing checklist (real device)

- Cold start: welcome screen, Skip/Continue Free, instant transition to Home.
- Google One-Tap / OTP sheet / email+password sign-in; returning user sees the
  biometric lock and can unlock or disable biometrics.
- Scan a multi-page document and confirm a local PDF appears in Files.
- Open/share a PDF and image into Fileora from another app (`VIEW`/`SEND`).
- Run offline tools from Home, All Tools and pinned/recent lists.
- Preview PDF/image/text files from the library, picker and result sheet; page
  through a multi-page PDF and exit back to the same screen.
- Use the page picker on Extract/Delete/Duplicate/Rotate/Crop and reorder,
  rotate and remove pages in Organize PDF, then open the result preview.
- Continue a finished output into a suggested next tool and confirm the file
  is pre-selected without picking it again.
- Open Activity & insights from Home or Profile and confirm charts, filters,
  clear history and run-again all reflect real recorded runs.
- Run a secure cloud job: upload progress notification, download, share, then
  purge the server copy and confirm the verified 0-byte state.
- Encrypt a file in Vault, background the app, return and confirm it re-locks.
- Verify ads appear only for the Free plan and disappear after plan refresh.
- Rotate, change dark/light/system appearance, use gesture back, airplane mode.
