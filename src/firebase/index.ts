import type { FirebaseApp } from 'firebase/app';
import type { Arrangement, Groove, InferenceMode as Mode, Provider } from '../types';

// The bundler injects only public Firebase web settings. Tests may omit the define.
declare const __PULSE_CONFIG__: Record<string, string>;
const env = typeof __PULSE_CONFIG__ === 'undefined' ? {} : __PULSE_CONFIG__;
const options = {
  apiKey: env.PULSE_FIREBASE_API_KEY, authDomain: env.PULSE_FIREBASE_AUTH_DOMAIN,
  projectId: env.PULSE_FIREBASE_PROJECT_ID, storageBucket: env.PULSE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.PULSE_FIREBASE_MESSAGING_SENDER_ID, appId: env.PULSE_FIREBASE_APP_ID
};
export const configured = Boolean(options.apiKey && options.projectId && options.appId);
export const cloudEnabled = configured && Boolean(env.PULSE_FIREBASE_RECAPTCHA_SITE_KEY) && env.PULSE_ENABLE_CLOUD === 'true';
let cloudStatus = cloudEnabled ? 'Firebase configured' : 'Local storage';
export const getFirebaseStatus = () => cloudStatus;
let appPromise: Promise<FirebaseApp> | undefined;
let deviceAppPromise: Promise<FirebaseApp> | undefined;
let cloudAppPromise: Promise<FirebaseApp> | undefined;
function baseApp() {
  if (!configured) throw new Error('Firebase configuration missing');
  return appPromise ??= import('firebase/app').then(({ initializeApp }) => initializeApp(options, 'pulsesketch'));
}
// The Node distribution has no Chrome adapter. The browser SDK also requires
// an installed Prompt API. Without its adapter the SDK can route to the cloud.
export function supportsDeviceSDK() {
  return typeof window !== 'undefined' && typeof document !== 'undefined'
    && document.defaultView === window && typeof Bun === 'undefined'
    && 'LanguageModel' in window && Boolean(window.LanguageModel);
}
async function deviceApp() {
  if (!configured || !supportsDeviceSDK()) throw new Error('Browser device SDK unavailable');
  // Device inference must never initialize a signed-in user or cache the AI
  // instance before the cloud app installs its App Check provider.
  return deviceAppPromise ??= import('firebase/app').then(({initializeApp}) =>
    initializeApp(options, 'pulsesketch-device'));
}
async function cloudApp(signal?:AbortSignal) {
  signal?.throwIfAborted();
  if (!cloudEnabled) throw new Error('Cloud disabled');
  cloudAppPromise ??= (async () => {
    const app = await baseApp();
    if (env.PULSE_FIREBASE_RECAPTCHA_SITE_KEY) {
      const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');
      signal?.throwIfAborted();
      initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.PULSE_FIREBASE_RECAPTCHA_SITE_KEY),
        isTokenAutoRefreshEnabled: true });
    }
    return app;
  })().catch(error => { cloudAppPromise = undefined; throw error; });
  return cloudAppPromise;
}
let modelName = env.PULSE_FIREBASE_MODEL || 'gemini-3.5-flash-lite';
let configPromise: Promise<void> | undefined;
async function remoteModel(app: FirebaseApp, signal:AbortSignal) {
  configPromise ??= (async () => {
    const rc = await import('firebase/remote-config');
    if (!await rc.isSupported()) return;
    signal.throwIfAborted();
    const settings = rc.getRemoteConfig(app);
    settings.settings.fetchTimeoutMillis = 1800;
    settings.settings.minimumFetchIntervalMillis = 12 * 60 * 60 * 1000;
    settings.defaultConfig = { pulse_model: modelName };
    await rc.fetchAndActivate(settings);
    const value = rc.getString(settings, 'pulse_model');
    if (/^gemini-[a-z0-9.-]{1,70}$/.test(value)) modelName = value;
  })().catch(() => { if (signal.aborted) configPromise = undefined; });
  await configPromise;
  return modelName;
}
export async function firebaseGenerate(prompt: string, mode: Mode, signal: AbortSignal): Promise<{text: string; provider: Provider}> {
  const device = mode === 'only_on_device';
  signal.throwIfAborted();
  const app = device ? await deviceApp() : await cloudApp(signal);
  const { getAI, GoogleAIBackend, getGenerativeModel, InferenceMode, InferenceSource } = await import('firebase/ai');
  const sdkMode = { only_on_device: InferenceMode.ONLY_ON_DEVICE, prefer_on_device: InferenceMode.PREFER_ON_DEVICE,
    only_in_cloud: InferenceMode.ONLY_IN_CLOUD }[mode];
  const selectedModel = device ? modelName : await remoteModel(app,signal);
  signal.throwIfAborted();
  if (device && !supportsDeviceSDK()) throw new Error('Device model unavailable');
  const model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), {
    mode: sdkMode, onDeviceParams: { createOptions: {signal, expectedInputs: [{type:'text',languages:['en']}], expectedOutputs: [{type:'text',languages:['en']}]} },
    inCloudParams: { model: selectedModel,
      generationConfig: { responseMimeType: 'application/json', temperature: .65, maxOutputTokens: 4096 } }
  }, { timeout: 45000 });
  signal.throwIfAborted();
  const { response } = await model.generateContent(prompt, { signal });
  signal.throwIfAborted();
  const source = response.inferenceSource;
  if (source === InferenceSource.ON_DEVICE && mode !== 'only_in_cloud') return {text: response.text(), provider:'browser-model'};
  if (source === InferenceSource.IN_CLOUD && !device) return {text: response.text(), provider:'cloud'};
  throw new Error('Inference source unavailable');
}
let authPromise: Promise<string> | undefined;
async function anonymousUser(app: FirebaseApp, signal?:AbortSignal) {
  const {getAuth, signInAnonymously} = await import('firebase/auth');
  signal?.throwIfAborted();
  const auth = getAuth(app);
  await auth.authStateReady();
  signal?.throwIfAborted();
  if (auth.currentUser) return auth.currentUser.uid;
  // Coalesce only dispatched sign-ins. A cancelled caller cannot poison
  // another project's pending authentication.
  return authPromise ??= signInAnonymously(auth).then(result => result.user.uid)
    .finally(() => { authPromise = undefined; });
}

const pendingWrites = new Map<string, Promise<void>>();
export async function saveProject(groove: Groove, arrangement?: Arrangement | null, signal?: AbortSignal): Promise<{ok:boolean;message:string}> {
  if (!cloudEnabled || globalThis.navigator?.onLine === false) return {ok:false, message:'Firestore unavailable. Project stays on this device.'};
  try {
    signal?.throwIfAborted();
    const id = encodeURIComponent(groove.id || 'untitled').replace(/\./g,'%2E');
    const snapshot = JSON.parse(JSON.stringify({name:groove.name.slice(0,120), groove, arrangement:arrangement ?? null, version:1}));
    // Queue before the first await. A dispatched Firestore commit cannot be
    // cancelled, so the next save must wait for its acknowledgement.
    const previous = pendingWrites.get(id) ?? Promise.resolve();
    const write = previous.then(async () => {
      signal?.throwIfAborted();
      const app = await cloudApp(signal);
      const uid = await anonymousUser(app, signal);
      const {getFirestore, doc, setDoc, serverTimestamp} = await import('firebase/firestore/lite');
      signal?.throwIfAborted();
      const ref = doc(getFirestore(app), 'users', uid, 'projects', id);
      await setDoc(ref, {...snapshot, updatedAt:serverTimestamp()});
    });
    const settled = write.catch(() => {});
    pendingWrites.set(id, settled);
    try { await write; }
    finally { if (pendingWrites.get(id) === settled) pendingWrites.delete(id); }
    cloudStatus = 'Firestore synced';
    return {ok:true, message:'Project saved to your private Firestore collection.'};
  } catch {
    if (signal?.aborted) return {ok:false, message:'Firestore save cancelled.'};
    cloudStatus = 'Firestore unavailable';
    return {ok:false, message:'Firestore save failed. Project stays on this device.'};
  }
}
