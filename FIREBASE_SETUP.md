# Firebase setup

PulseSketch works without Firebase. This repository does not provision services, enable billing or deploy anything.

Copy .env.example to .env and fill the public Firebase Web app configuration. Enable cloud explicitly with PULSE_ENABLE_CLOUD=true. Never include service-account keys in client settings. Rebuild after changes.

Enable Firebase AI Logic with the Google AI backend and chosen model, anonymous Authentication and Firestore. Deploy firestore.rules through your project workflow. firebase.json also configures Hosting for dist. Optional Remote Config string pulse_model overrides the configured model; failure retains the default.

## SDK and provenance

The implementation is typechecked against firebase 13.4.0, including getAI, GoogleAIBackend, enhanced getGenerativeModel, InferenceMode and InferenceSource. Cloud uses ONLY_IN_CLOUD with inCloudParams; compatible browser paths use ONLY_ON_DEVICE with onDeviceParams. Model output becomes bounded musical parameters; it cannot change routes, database paths or execute code. Provider labels derive from successful response paths. Deterministic fallback is Local engine, never Nano.

## App Check

Register reCAPTCHA Enterprise, configure allowed origins and set PULSE_FIREBASE_RECAPTCHA_SITE_KEY. App Check initializes before cloud clients. A separate app isolates device SDK initialization.

Development-only PULSE_APPCHECK_DEBUG_TOKEN accepts a registered token or true for the SDK debug flow. Register generated tokens in Firebase before protected requests. The local server emits this setting at /dev-config.js only on loopback URLs; production contains an empty stub, and the build allowlist excludes it. A valid Enterprise provider configuration is still required. Remove debug settings before deployment.

.env, Android google-services.json, SDK paths and debug secrets are ignored by Git. Web app settings identify the public client and are not service-account credentials.

## Persistence and offline

Saving authenticates anonymously and writes only to users/{uid}/projects/{escapedProjectId}. Fields: name, groove, arrangement, version, updatedAt. Rules enforce path ownership and reject extra top-level fields; there is no permissive catch-all.

Device-only and airplane requests do not start cloud inference, Auth, Remote Config or Firestore. Cancellation aborts pending work where supported; a request already sent cannot be unsent. Local autosave survives service failures, and the transport never waits on services.

## Live acceptance

On a configured project, choose Cloud only and Arrange. Confirm actual Cloud Gemini provenance, accepted sections, playable differences and measured latency. Save and verify the document under the current UID. Test cross-user denial with Firebase rules tooling before production.

Enable airplane mode, disconnect network and mutate while playing. Record actual model/device/provider, network state and latency distribution. Only claim Nano after compatible hardware and an installed model respond.

Portable tests use the official SDK with intercepted transport, without billed inference. They verify supported APIs, payload parsing, cancellation and fallback. See LIVE_VERIFICATION.md for the hosted browser results. A successful token exchange does not by itself establish the shared project’s enforcement policy. Physical Android installation and Nano inference were not tested.
