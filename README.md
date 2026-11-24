# PulseSketch

A tactile four-track synthesizer, polyrhythmic sequencer and hybrid music studio. Bun, strict TypeScript, raw Web Audio, Canvas 2D, native CSS and Kotlin; no UI framework or sample packs.

## Start

```sh
bun install --frozen-lockfile
bun run build
bun run serve
```

Open http://127.0.0.1:4173 and press Play for the 128 BPM F-minor Pocket signal patch. Browser sound requires a user gesture. Instruments: dual-oscillator/FM lead, acid/sub bass, six synthesized drums and a chord pad.

Select tracks, drag knobs vertically, toggle steps and adjust mute/solo/levels. Focused knobs accept arrows. Independent loop lengths produce polyrhythms. Space toggles transport, 1–4 selects tracks, Z–M / Q–P plays notes. Undo preserves edits.

## Hybrid routes

Device-only and airplane requests stay local. Ready native/browser models may produce a bounded response. Otherwise a deterministic musical generator provides a playable variation labeled **Local engine**, never Nano. Provider and measured latency reflect the actual response path.

Configured Cloud-only requests use official Firebase AI Logic APIs. Failed services produce an explicit local fallback. No credentials are needed for local playback, mutation, arrangement or export. See [FIREBASE_SETUP.md](FIREBASE_SETUP.md).

Arrange creates Intro / Verse / Drop / Bridge / Outro. Play song schedules the full structure; select sections to audition them. Mix critique reviews musical/patch settings, without claiming measured audio analysis.

## Exports

WAV is stereo 16-bit PCM rendered by OfflineAudioContext using live synthesis voices. MIDI is type 1 at 480 PPQ with four tracks, tempo changes and GM percussion. Both contain four bars or the full existing arrangement. JSON exports the musical snapshot. Edits autosave locally; Save project also writes to user-scoped Firestore when configured and permitted. An installed service worker supports reopening an already cached app offline.

## Verify

```sh
bunx tsc --noEmit
bun test
bun run build
bun run verify
```

Install Chromium with `bunx playwright install chromium` or set PULSE_CHROMIUM_EXECUTABLE. QA starts a local server, blocks external traffic, tests controls/playback, analyzes rendered WAV and captures desktop 1920×1080/mobile 390×844 evidence in media/.

**Source candidate:** compilation, portable tests and build run here. This environment blocks Chromium's local singleton socket and rejects escalation. Actual screenshots/PCM measurements have not been obtained. The v1 release gate remains pending; see [VERIFICATION.md](VERIFICATION.md).

[android/README.md](android/README.md) covers the Kotlin shell, Nano readiness and export picker. Android build/install/inference is device-unverified. [ARCHITECTURE.md](ARCHITECTURE.md) documents contracts; [DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md) is the demo draft. Nothing is publicly deployed/submitted. Original SPEC.md and Apache-2.0 LICENSE are unchanged.
