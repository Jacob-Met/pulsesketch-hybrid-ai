# PulseSketch for Android

Build the browser instrument with `bun install --frozen-lockfile` and `bun run build` in the repository root. Open the `android` directory in Android Studio with JDK 17, Gradle 8.13 and Android SDK 36. Sync, then run the app target on a device with an up-to-date Android System WebView. Alternatively, run `gradle :app:assembleDebug` inside this directory. Gradle copies the web build into APK assets before assembling.

The native shell serves bundled assets using an HTTPS WebViewAssetLoader origin. Its origin-scoped, main-frame message listener exposes model status and bounded generation requests. On a compatible device with a previously downloaded Gemini Nano model, the ML Kit GenAI Prompt API performs inference through AICore. A missing model, unsupported WebView, unavailable AICore, timeout or rejected inference falls through to the instrument’s local engine. The shell never downloads a model during a jam. Firebase cloud inference uses the web bundle’s configured Firebase AI Logic route.

For device acceptance, launch once with networking disabled, select Device only, play the transport, trigger a mutation, and inspect provider provenance. A Nano label requires a real model response. Repeat on an unsupported device to verify the Local engine route. Desktop browser QA cannot establish Android APK compatibility, hardware latency or native model readiness.

[Google ML Kit GenAI Prompt API for Android](https://developers.google.com/ml-kit/genai/prompt/android/get-started)

On supported WebViews, WAV, MIDI and JSON export open Android’s system document picker. The page streams bounded chunks to the user-selected destination and waits for an acknowledgement after each write. Verify each format on your target device, including cancellation and writing to a remote document provider.
