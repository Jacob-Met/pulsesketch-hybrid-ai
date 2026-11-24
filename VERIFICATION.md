# Verification ledger — 24 November 2026

This delivery is a source candidate. The v1.0.0 release gate remains open.

## Source checks

Bun 1.4.5, TypeScript 7.0.2, Firebase 13.4.0, Playwright 1.65.1. TypeScript and production builds pass. The final portable test counts and bundle metrics are recorded in SOURCE_CHECKS.json.

Tests exercise deterministic rhythm/probability, swing, independent MIDI parsing, durations across tempo boundaries, musical bounds, key/mode remapping, chord voice leading, direction-driven arrangements, native/browser response correlation, request cancellation, device/airplane routing, ordered Firestore saves and rejection of malformed saved sessions. Firebase tests use the official SDK with intercepted transport, without billed inference.

## Browser restriction

System Chromium exits before creating a page at process_singleton_posix.cc:297: socket() failed: Operation not permitted. The official escalation attempt was rejected because sandbox approval is disabled. The restriction was not bypassed.

Consequently, actual browser playback, OfflineAudioContext WAV signal, screenshot quality, console-error counts and 60 FPS/frame-CPU claims remain unverified. No placeholder screenshots or invented measurements are supplied. The implemented harness measures these outcomes when run in a permitted environment.

## Remaining release gate

Run bun run verify in a permitted local browser environment, or manually dispatch .github/workflows/verify.yml. That workflow has not been dispatched. Review actual media/desktop.png, media/mobile.png, media/verification.json, exports and console output. Fix failures and visually inspect both viewports before tagging v1.0.0. The workflow does not automatically tag, publish or deploy.

Live Firebase responses, real App Check/Firestore enforcement, Android build/install and Nano inference/latency were not exercised. Complete FIREBASE_SETUP.md and android/README.md acceptance procedures before claiming those results. A browser pass does not prove real device or service performance.
