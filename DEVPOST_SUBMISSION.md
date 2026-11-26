# Project name
PulseSketch

## Elevator pitch
Play a four-track synth offline. Then ask Gemini to turn that exact loop into a five-section song you can play, edit and export.

## Try it
https://hamon-pulsesketch.web.app/ — press **Play** to unlock browser audio. Headphones recommended. Shorten the bass loop to seven steps, then listen to it move against the sixteen-step lead. Strike nearer the top of a pad for a louder new step.

## Inspiration
A loop often arrives before a song does. We wanted an instrument that lets a musician keep playing through that gap. A filter sweep shouldn't wait for a network round trip. Deciding what comes after the drop can.

## What it does
PulseSketch synthesizes a lead, bass, drum kit and chord pad in the browser. Each track can run at its own loop length. The stereo scope and spectrum respond to the master signal, and the encoders change the sound as it plays. In airplane mode a deterministic engine can reshape a bassline without contacting a server. Reconnect, choose Cloud only, and Arrange turns the current musical state into playable song sections. Mix critique reads the arrangement and patch settings, not a microphone feed. Save privately or export stereo WAV, type-1 MIDI and project JSON.

## How we built it
TypeScript and Web Audio handle synthesis and timing. Canvas 2D draws the signal display. Firebase AI Logic uses Gemini for structured musical plans; we validate the parameters before applying them. Remote Config can select the model. reCAPTCHA Enterprise App Check initializes before cloud clients. Anonymous Firebase Authentication scopes Firestore saves to each user's collection. A Kotlin Android shell shares the web instrument and checks ML Kit model availability over an origin-scoped bridge.

## Challenges and what we learned
The difficult part wasn't writing a description of a song. It was making the description playable without letting a late model answer replace a newer edit. We validate note ranges and section plans, preserve the musician's edits, and label the provider that actually returned the result. A deterministic fallback is useful precisely because we don't pretend it's Gemini Nano.

## What we're proud of
During the recorded take, we disconnected the browser and mutated a bassline in 11 ms. After reconnecting, Gemini returned *F Minor Lift*: Intro, Verse, Drop, Bridge and Outro, two bars apiece. The same session generated a mix critique, saved to Firestore and exported MIDI and audio. That is one observed performance, not a latency guarantee.

## What's next
Test the Android bridge with a compatible physical device and installed on-device model, and give musicians more ways to compare arrangements without losing their original groove.

## Built with
TypeScript, Bun, Web Audio API, Canvas 2D, Firebase AI Logic, Gemini, Firebase Remote Config, Firebase App Check, reCAPTCHA Enterprise, Firebase Authentication, Cloud Firestore, Firebase Hosting, Kotlin, Android WebView, ML Kit.

## Submission links / publisher notes (not part of story)
- Demo video: upload `PulseSketch-Demo-1080p60.mp4` to an organizer-accepted public video host, then paste its URL. Use the supplied thumbnail and English captions.
- Source: https://github.com/Jacob-Met/pulsesketch-hybrid-ai — currently private. Owner: arrange judge access or make public if required before submitting.
- Gallery order: Instrument → Offline → Arrangement → Song → Critique. The Android segment is an architecture explanation, not a device-inference demo.
- Public submission and video-host upload have not been performed. Confirm team, eligibility and any required AI-use disclosures before submitting. The narration uses a synthetic voice; the musical soundtrack is the actual instrument performance.
