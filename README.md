# PulseSketch

**Make a loop. Turn it into a song.** PulseSketch is a browser music studio with a four-track synthesizer, independent loop lengths and a hybrid AI arranger. It generates sound with Web Audio; no sample packs, microphone or judge account needed.

[Open the live studio](https://hamon-pulsesketch.web.app/) · [Architecture](ARCHITECTURE.md) · [Firebase setup](FIREBASE_SETUP.md)

## 60-second judge quickstart

1. Press **Play** to hear the starter groove. Toggle a sequencer step or drag a synth knob while the stereo scope moves.
2. Turn on **Airplane mode**, choose **Bassline**, then click **Mutate**. Hear the variation and check the **Last AI result** badge. On an ordinary browser it reads **Local engine · no model**.
3. Turn Airplane mode off. Leave **Auto hybrid** selected, or choose **Cloud only** to request the hosted path explicitly. Type **“Build a dark, syncopated five-part club track with a sparse breakdown”** and click **Arrange**. Wait for the result and check for **Cloud Gemini · Firebase AI Logic** (or the actual local/device source).
4. Click **Play song**, audition a section, then export **WAV**, **MIDI** or **JSON**. Mix critique reads project settings, not microphone audio.

## Hybrid architecture

| Path | What runs | Result badge |
| --- | --- | --- |
| Auto hybrid | Quick mutations stay local. Arrange and mix critique may use Firebase AI Logic `PREFER_ON_DEVICE`, with Gemini in the cloud when a device model isn't available. | The actual provider, not the selected preference |
| Device only / Airplane | Use an available native/browser model or the deterministic music engine. No cloud requests. | **On-device** or **Local engine · no model** |
| Cloud only | Ask Firebase AI Logic for a structured musical response and validate it before applying. Enterprise App Check attests requests; service failure can fall back locally. | **Cloud Gemini · Firebase AI Logic** only for a cloud result |

Edits autosave in the browser. A cached session can reopen offline. **Save project** can optionally sync to user-scoped Firestore when configured; playback and exports do not depend on it.

## Run locally

```sh
bun install --frozen-lockfile
bun run build
bun run serve
# Open http://127.0.0.1:4173
```

```sh
bun run typecheck
bun test
```

The local build works without Firebase keys. See [Firebase setup](FIREBASE_SETUP.md) for hosted configuration and [Android integration](android/README.md) for the optional native shell. The browser route does not establish native Android performance.

Licensed under [Apache-2.0](LICENSE).
