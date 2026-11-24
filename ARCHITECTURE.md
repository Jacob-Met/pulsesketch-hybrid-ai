# PulseSketch architecture

## Product
A single playable instrument: four synthesis tracks, a sixteen-step polyrhythmic sequencer, hardware faceplate, reversible musical mutations and arrangement timeline. The transport never awaits inference. Default tempo 128 BPM; default key F minor. Native Web Audio and Canvas; no UI framework.

## Ownership and working directories
Canonical main: /workspace/pulsesketch/app. Peer worktrees: /workspace/pulsesketch/wt/p1 (audio), p2 (AI/Firebase), p3 (UI/Android/tests). The current user directive overrides the obsolete /workspace/app examples embedded in SPEC.md. Only the designated PulseSketch repository may be accessed. Lead owns shared contracts, default state, main, build, docs and integration. Peers commit their own paths and the lead merges.

## Shared contract
src/types.ts is authoritative. All normalized numeric musical values (velocity, probability, volume, pan apart from -1..1, sustain, drive, chorus, fmAmount, swing) use 0..1; swing is limited to .75. Cutoff is Hz, resonance Q, envelope seconds, detune cents. Steps hold MIDI note numbers and optional chord notes or drum voice lists. Each track has its own length (1..16), independent phase derived from absolute transport step. No audio-clock work awaits network or inference.

### Audio (p1)
src/audio/index.ts exports createAudioEngine(onStep?: (step: number, time: number) => void). Engine methods: start(groove): Promise<void>, stop(): void, updateGroove(groove): void, noteOn(track: TrackId, note: number, velocity?: number): void, noteOff(note: number): void, getAnalyser(): AnalyserNode | null, dispose(): void. Additional metrics allowed. Export renderWav(groove, options?: {bars?: number; sampleRate?: number; arrangement?: Arrangement}): Promise<Blob>, renderMidi(groove, options?: {bars?: number; arrangement?: Arrangement}): Blob. Live/offline synthesis shares voice code. Output has headroom, limiter, release tails and finite samples. MIDI type 1 with tempo and program/percussion mapping.

### AI/Firebase (p2)
src/ai/index.ts exports mutateGroove(groove, kind: MutationKind, options: AiOptions): Promise<MutationResult>, arrangeGroove(groove, options): Promise<ArrangementResult>, critiqueMix(groove, options): Promise<CritiqueResult>. Pure deterministic fallback helpers should be exported for tests. Local mutations must be deterministic per seed and strictly preserve supported ranges. Infer using installed firebase/ai declarations, never invent SDK model APIs. Only claim Nano/cloud when a real response was obtained. Device-only and airplane modes cannot initiate cloud/auth/Firestore requests. Cloud mode without config reports a clearly labeled local fallback. Budget/timeout model work so playback stays independent. Never execute a paid cloud request during QA.

src/firebase/index.ts exposes getFirebaseStatus(): string and saveProject(groove, arrangement?): Promise<{ok: boolean; message: string}>. Config uses explicit public client environment allowlist, auth is anonymous and user scoped; debug App Check token is runtime/development-only, never hardcoded in output. Remote Config is optional with timeout. Deterministic fallback is not Gemini Nano and the UI must say Local engine.

### UI/Android/QA (p3)
src/ui/index.ts exports mountUI(root: HTMLElement, initial: AppState, actions: UIActions): {update(next: AppState): void; destroy(): void}. UI owns canvas drawing with reusable buffers and keyboard bindings, while main owns all musical/application state. Render updates must preserve knob pointer capture/input focus and not rebuild DOM each step. A six-knob row uses custom rotary controls; steps and switches are accessible buttons. Desktop and mobile must be fully usable; no horizontal document overflow. UIActions is the complete contract. Scope reads actions.getAnalyser(). No unmeasured latency/model-readiness claims.
Android bridge uses a local-origin WebView with narrowly scoped JavaScript interface, never exposes arbitrary execution or navigation. Report installed on-device model availability honestly. Include buildable Kotlin project source and clearly separate desktop-verified from Android-device-unverified behavior.

### Main/QA bridge (Lead)
Main imports the three peer modules, creates state from src/state.ts, wires keyboard/UI actions, persists bounded local snapshots, supports undo and JSON/WAV/MIDI downloads. For Playwright window.__pulse exposes {getState, actions, renderWav, renderMidi, mutateGroove, arrangeGroove, critiqueMix, getMetrics}. Expose only in localhost or ?qa=1; QA captures actual media at 1920x1080 and 390x844 and verifies audio signal, MIDI header, mutation bounds, uninterrupted transport, fallback provenance, no uncaught console/page errors.

## Delivery and evidence
Only an integrated build passing tsc, Bun tests, build and Chromium QA is a release. Screenshots require visual inspection. Genuine cloud/Nano/device performance is unverified until configured hardware/service tests occur. No invented success or latency numbers. Keep LICENSE and SPEC.md byte-for-byte.

## Integrated refinements

AppState.step is the absolute pattern step, or the active section's local step during song playback, so independent loop lengths show the correct phase. setArrangement schedules section transitions in the audio clock. The UI displays the playing section's pattern. AI results are revision-guarded; route/airplane changes cancel outstanding inference and queued saves. Firestore writes serialize per project within one app instance. Complete saved-session guards reject malformed patches before the initial UI render. BFCache restores retain the instrument DOM. Native exports await document picker/write acknowledgement before reporting success.

## Current release gate

The source candidate compiles, passes portable tests and builds. Chromium is blocked before page creation and permission escalation was rejected, so v1.0.0 remains untagged. SOURCE_CHECKS.json and VERIFICATION.md distinguish implementations from observed runtime evidence. The manual-only GitHub workflow has not run. No live Firebase or Android-device claims are made.
