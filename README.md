# PulseSketch

A tactile six-track groove instrument, polyrhythmic sequencer and hybrid music studio. Bun, strict TypeScript, Web Audio, Canvas 2D, native CSS and Kotlin; no UI framework or sample packs. Sound comes from the Hamon audio engine (Rust compiled to WebAssembly).

## Start

```sh
bun install --frozen-lockfile
bun run build
bun run serve
```

Open http://127.0.0.1:4173 and press Play for the Night Drive pattern. Browser sound requires a user gesture.

## Sound

Six tracks: drums, bass, keys, lead, pad and perc/fx. Each track picks an instrument from the engine's catalog (electric, tine and felt pianos, koto, shamisen, organ, FM bell, supersaw, glide and bowed leads, vocal chop, brass stab, sub, pulse, 808, reese and acid basses, saw, warm and string pads, plucks, risers, impacts) and its knobs are that instrument's own parameters. Drum tracks pick a kit (studio, 808, house, dusty lo-fi) and each step places one of twelve hits: pick the hit, then tap pads.

Notes are rendered by the engine in background workers and cached, so playback never waits on synthesis: a song is ready within a second or so of pressing Play and the rest renders ahead of the playhead. Turning a knob re-renders the affected notes while the old sound keeps playing. Every track has level, pan, reverb, delay and duck; the kick ducks bass, pads and anything else you set, through a hall reverb, a dotted-eighth delay, a glue compressor and a limiter.

Four built-in songs, each a full arrangement (Intro, Verse, Drop, Bridge, Outro) with risers into the drop, an impact and crash on its downbeat, filter sweeps and a stripped-back bridge: **Night Drive** (synthwave), **Rooftop** (lo-fi), **Acid Floor** (acid house) and **Kanda Rain** (koto and tine piano with a breathy lead over a soft beat).

Select tracks, drag knobs vertically, toggle steps and adjust mute/solo/levels. Focused knobs accept arrows. Independent loop lengths produce polyrhythms. Space toggles transport, 1–6 selects tracks, Z–M / Q–P plays notes. Undo preserves edits.

## Hybrid routes

A direction that names a part (bassline, drums, lead, chords, pad, perc) changes that part. Device-only and airplane requests stay local. Ready native/browser models may produce a bounded response. Otherwise a deterministic musical generator provides a playable variation labeled **Local engine**, never Nano. Provider and measured latency reflect the actual response path.

Configured Cloud-only requests use official Firebase AI Logic APIs. Failed services produce an explicit local fallback. No credentials are needed for local playback, mutation, arrangement or export. See [FIREBASE_SETUP.md](FIREBASE_SETUP.md).

Arrange creates Intro / Verse / Drop / Bridge / Outro. Play song schedules the full structure; select sections to audition them. Mix critique reviews musical/patch settings, without claiming measured audio analysis.

## Exports

WAV is rendered by the Hamon engine and mastered to -14 LUFS integrated with a -1 dBTP ceiling (48 kHz, 24-bit stereo). MIDI is type 1 at 480 PPQ with six tracks, tempo changes and GM percussion. Both contain four bars or the full existing arrangement. JSON exports the musical snapshot. Edits autosave locally; Save project also writes to user-scoped Firestore when configured and permitted. An installed service worker supports reopening an already cached app offline.

## Verify

```sh
bunx tsc --noEmit
bun test
bun run build
bun run verify
```

Install Chromium with `bunx playwright install chromium` or set PULSE_CHROMIUM_EXECUTABLE. QA starts a local server, blocks external traffic, tests controls/playback, analyzes rendered WAV and captures desktop 1920×1080/mobile 390×844 evidence in media/.

**Sound proof:** `bun tests/sound-proof.mjs <dir>` plays each built-in song in headless Chromium and exports its WAV; `bun tests/analyze-wav.mjs <dir> <song-id>…` measures sections and writes a spectrogram; `bun tests/screenshots.mjs` writes the 1920×1080 and 390×844 screenshots to media/.

[android/README.md](android/README.md) covers the Kotlin shell, Nano readiness and export picker. Android build/install/inference is device-unverified. [ARCHITECTURE.md](ARCHITECTURE.md) documents contracts; [DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md) is the demo draft. Nothing is publicly deployed/submitted. Original SPEC.md and Apache-2.0 LICENSE are unchanged.
