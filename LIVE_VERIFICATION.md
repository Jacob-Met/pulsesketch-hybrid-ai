# Hosted take — 26 November 2026 (UTC)

- Site: https://hamon-pulsesketch.web.app . Only its Hosting release was deployed. No shared Firestore rules or project-wide policy changes.
- Typecheck passed; 15 Bun tests passed, 0 failures. Isolated local build passed `bun tests/verify.mjs`: Chromium 159.0.8154.6, 1920px desktop and 390px mobile with no horizontal overflow or console errors, cold offline reload, stereo 44.1 kHz test WAV (peak 0.7973, RMS 0.0900).
- Production browser on chi01-node: live Web Audio; offline browser + airplane bass mutation reported Local engine, 11 ms. Online, Enterprise App Check token exchange returned HTTP 200, as did Remote Config fetch, both Firebase AI Logic generateContent calls (`gemini-3.5-flash-lite`), anonymous sign-up and Firestore commit. No page or console errors in this take. This verifies attestation on the hosted origin, not rejection of unattested traffic across the shared project.
- Arrangement: F Minor Lift, five 2-bar sections. Arrange showed Cloud Gemini (5998 ms), mix critique Cloud Gemini (4307 ms). WAV/MIDI/JSON downloaded. This was a real hosted run, not intercepted traffic. Latencies are single-run observations.
- Android: Kotlin shell and ML Kit bridge in source; no Android device or Nano inference claim. Browser deterministic fallback is explicitly labelled Local engine.
