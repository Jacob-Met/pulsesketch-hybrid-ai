import { createAudioEngine, renderWav, renderMidi } from './audio';
import { defaults, isKit, spec } from './audio/catalog';
import { sharedHamon } from './audio/hamon';
import { buildSong } from './audio/songjson';
import { parts as buildParts } from './audio/pattern';
import { mutateGroove, arrangeGroove, critiqueMix, cancelInference } from './ai';
import { getFirebaseStatus, saveProject } from './firebase';
import { mountUI } from './ui';
import { createInitialState, createDefaultGroove, validGroove, validArrangement, STORAGE_KEY } from './state';
import { repairArrangement, repairGroove } from './repair';
import { loadSong, songInfos } from './songs';
import type { Arrangement, Groove, MutationKind, UIActions } from './types';

const hamon = sharedHamon();
let soundError = '';
try { await Promise.race([hamon.catalog(), new Promise((_, reject) => setTimeout(() => reject(new Error('The sound engine took too long to start.')), 15000))]); }
catch (error) { soundError = error instanceof Error ? error.message : 'The sound engine could not start.'; }

const state = createInitialState();
repairGroove(state.groove);
state.sound.ready = !soundError;
if (soundError) state.message = soundError;
try {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    const saved = JSON.parse(raw);
    if (saved.version === 2 && validGroove(saved.groove)) {
      state.groove = repairGroove(saved.groove);
      if (validArrangement(saved.arrangement)) state.arrangement = repairArrangement(saved.arrangement);
      state.message = 'Your last idea, right where you left it.';
    }
  }
} catch { /* a damaged save is ignored */ }
const history: {groove: Groove; arrangement: Arrangement | null}[] = [];
let revision = 0, operation = 0, lastKnobAt = 0, lastKnob = '';
let transportOperation = 0;
let pendingSave: AbortController | undefined;
let persistTimer: ReturnType<typeof setTimeout> | undefined;
let soundTimer: ReturnType<typeof setTimeout> | undefined;
let ui: ReturnType<typeof mountUI> | undefined;
const engine = createAudioEngine((absoluteStep: number) => {
  state.step = absoluteStep;
  if (state.songPlaying && state.arrangement) {
    state.activeSection = engine.getMetrics().activeSection;
    const sections = state.arrangement.sections, section = sections[state.activeSection];
    if (section) {
      const total = sections.reduce((n, s) => n + s.bars * 16, 0), offset = sections.slice(0, state.activeSection).reduce((n, s) => n + s.bars * 16, 0);
      state.step = absoluteStep % total - offset;
      state.groove = section.groove;
    }
  }
  ui?.update(state);
}, hamon);
engine.updateGroove(state.groove);
engine.focus(state.focusedTrack);
if (state.arrangement) engine.warm(state.arrangement);
engine.prepare();
engine.onSound(() => {
  if (soundTimer) return;
  soundTimer = setTimeout(() => {
    soundTimer = undefined;
    const sound = engine.sound();
    state.sound = {...state.sound, ...sound};
    ui?.update(state);
  }, 120);
});
function refresh() { state.firebaseStatus = getFirebaseStatus(); ui?.update(state); }
function cancelPending() { operation++; cancelInference(); pendingSave?.abort(); pendingSave = undefined; state.ai.busy = false; }
function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({version: 2, groove: state.groove, arrangement: state.arrangement})); }
    catch { state.message = 'Local storage is full. Export your patch to keep this idea.'; ui?.update(state); }
  }, 240);
}
function checkpoint() { history.push({groove: structuredClone(state.groove), arrangement: structuredClone(state.arrangement)}); if (history.length > 40) history.shift(); state.canUndo = true; }
function changed(message?: string) {
  revision++;
  if (state.songPlaying) { state.songPlaying = false; engine.setArrangement(null); }
  engine.updateGroove(state.groove);
  if (message) state.message = message;
  persist(); refresh();
}
function edit(fn: (g: Groove) => void, message?: string, remember = true) {
  if (remember) checkpoint();
  state.groove = structuredClone(state.groove);
  fn(state.groove);
  changed(message);
}
function announceError(error: unknown) { state.message = error instanceof Error ? error.message : 'That operation could not finish. Your groove is safe.'; refresh(); }
async function download(blob: Blob, name: string) {
  const native = (window as Window & {PulseFiles?: {save(blob: Blob, name: string): Promise<void>}}).PulseFiles;
  if (native) { await native.save(blob, name); return; }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const safeName = () => state.groove.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pulsesketch';
async function mutate(kind: MutationKind, prompt?: string) {
  if (state.ai.busy) return;
  const startRevision = revision, id = ++operation;
  state.ai.busy = true; state.message = 'Shaping the next variation…'; refresh();
  try {
    const result = await mutateGroove(structuredClone(state.groove), kind, {mode: state.mode, airplane: state.airplane, prompt});
    if (id !== operation) return;
    if (startRevision !== revision) { state.message = 'Your newer edits are kept. Try the mutation again when ready.'; return; }
    if (!validGroove(result.groove)) throw new Error('The variation was outside the instrument’s limits. Your groove is unchanged.');
    checkpoint(); state.groove = repairGroove(result.groove); state.ai = {...result, busy: false}; changed(result.summary);
  } catch (error) { if (id === operation) announceError(error); }
  finally { if (id === operation) { state.ai.busy = false; refresh(); } }
}
async function arrange(prompt?: string) {
  if (state.ai.busy) return;
  const id = ++operation, startRevision = revision;
  state.ai.busy = true; state.message = 'Building a song around your groove…'; refresh();
  try {
    const result = await arrangeGroove(structuredClone(state.groove), {mode: state.mode, airplane: state.airplane, prompt});
    if (id !== operation) return;
    if (startRevision !== revision) { state.message = 'Your newer edits are kept. Arrange the current groove again.'; return; }
    if (!validArrangement(result.arrangement)) throw new Error('The arrangement could not be loaded safely. Your groove is unchanged.');
    checkpoint(); state.arrangement = repairArrangement(result.arrangement); state.songPlaying = false; engine.setArrangement(null); engine.warm(state.arrangement);
    state.activeSection = -1; state.ai = {...result, busy: false}; state.message = result.summary; revision++; persist();
  } catch (error) { if (id === operation) announceError(error); }
  finally { if (id === operation) { state.ai.busy = false; refresh(); } }
}
async function critique() {
  if (state.ai.busy) return;
  const id = ++operation, startRevision = revision;
  state.ai.busy = true; state.message = 'Listening to the balance…'; refresh();
  try {
    const result = await critiqueMix(structuredClone(state.groove), {mode: state.mode, airplane: state.airplane});
    if (id !== operation) return;
    if (startRevision !== revision) { state.message = 'The groove changed during critique. Run it again for the current mix.'; return; }
    state.ai = {...result, busy: false}; state.message = result.observations.join(' · ');
  } catch (error) { if (id === operation) announceError(error); }
  finally { if (id === operation) { state.ai.busy = false; refresh(); } }
}
async function exportFile(format: 'wav' | 'mid' | 'json') {
  if (state.exporting) return;
  state.exporting = true; state.message = format === 'wav' ? 'Rendering and mastering with the Hamon engine. Your live groove keeps playing…' : 'Preparing your export…'; refresh();
  const groove = structuredClone(state.groove), arrangement = state.arrangement ? structuredClone(state.arrangement) : undefined;
  try {
    if (format === 'json') await download(new Blob([JSON.stringify({version: 2, groove, arrangement}, null, 2)], {type: 'application/json'}), `${safeName()}.pulsesketch.json`);
    else if (format === 'mid') await download(renderMidi(groove, {bars: 4, arrangement}), `${safeName()}.mid`);
    else await download(await renderWav(groove, {bars: 4, arrangement}), `${safeName()}.wav`);
    state.message = format === 'json' ? 'Patch exported. Keep the idea moving.' : `${format.toUpperCase()} exported${arrangement ? ' · full arrangement' : ' · four-bar groove'}.`;
  } catch (error) { announceError(error); }
  finally { state.exporting = false; refresh(); }
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
function startTransport(token: number, message: string) {
  void engine.start(state.groove).then(() => {
    if (token !== transportOperation) return;
    state.playing = true; state.message = message; refresh();
  }).catch(error => {
    if (token !== transportOperation) return;
    state.playing = false; state.songPlaying = false; engine.setArrangement(null); announceError(error);
  });
}
const actions: UIActions = {
  togglePlay() {
    const token = ++transportOperation;
    if (state.playing || state.songPlaying) {
      engine.stop(); state.playing = false; state.songPlaying = false; engine.setArrangement(null); state.step = -1;
      state.message = 'Transport stopped. Your idea is saved here.'; refresh();
    } else { state.message = 'Warming up the notes…'; refresh(); startTransport(token, 'You’re live. Twist a knob or mutate the groove.'); }
  },
  playSong() {
    if (state.songPlaying) { actions.togglePlay(); return; }
    if (!state.arrangement) return;
    const token = ++transportOperation;
    engine.stop(); engine.setArrangement(state.arrangement); state.songPlaying = true; state.activeSection = 0;
    startTransport(token, 'Playing your complete arrangement. Select a section to audition it.');
  },
  setBpm(value) { if (Number.isFinite(value)) edit(g => { g.bpm = Math.round(clamp(value, 60, 180)); }); },
  setSwing(value) { if (Number.isFinite(value)) edit(g => { g.swing = clamp(value, 0, .75); }); },
  focusTrack(id) { state.focusedTrack = id; engine.focus(id); refresh(); },
  toggleStep(id, index) {
    if (index < 0 || index > 15) return;
    const pen = state.pen;
    edit(g => {
      const track = g.tracks[id], s = track.steps[index]!;
      if (!isKit(track)) { s.active = !s.active; return; }
      const hits = s.active ? [...(s.drums ?? [])] : [];
      const at = hits.indexOf(pen);
      if (at >= 0) hits.splice(at, 1); else hits.push(pen);
      s.drums = hits; s.vels = hits.map(() => s.velocity); s.active = hits.length > 0;
    });
  },
  setParam(key, value) {
    const p = spec(state.groove.tracks[state.focusedTrack].instrument)?.params.find(q => q.id === key);
    if (!p || !Number.isFinite(value)) return;
    const now = performance.now(), remember = lastKnob !== key || now - lastKnobAt > 500;
    lastKnob = key; lastKnobAt = now;
    edit(g => { g.tracks[state.focusedTrack].params[key] = clamp(value, p.min, p.max); }, undefined, remember);
  },
  setInstrument(id, instrument) {
    if (!spec(instrument)) return;
    edit(g => { const t = g.tracks[id]; t.instrument = instrument; t.params = defaults(instrument); }, `${spec(instrument)!.name} loaded on ${id}.`);
  },
  setSend(kind, value) {
    if (!Number.isFinite(value)) return;
    const now = performance.now(), remember = lastKnob !== kind || now - lastKnobAt > 500;
    lastKnob = kind; lastKnobAt = now;
    edit(g => { g.tracks[state.focusedTrack][kind] = clamp(value, 0, 1); }, undefined, remember);
  },
  setPen(hit) { state.pen = hit; refresh(); },
  toggleMute(id) { edit(g => { g.tracks[id].muted = !g.tracks[id].muted; }); },
  toggleSolo(id) { edit(g => { g.tracks[id].solo = !g.tracks[id].solo; }); },
  setVolume(id, value) { if (Number.isFinite(value)) edit(g => { g.tracks[id].volume = clamp(value, 0, 1); }); },
  setLength(id, value) { if (Number.isFinite(value)) edit(g => { g.tracks[id].length = clamp(Math.round(value), 1, 16); }, 'Independent track length set. Let the cycles overlap.'); },
  noteOn(note) { if (Number.isFinite(note)) engine.noteOn(state.focusedTrack, Math.round(clamp(note, 0, 127)), .8); },
  noteOff(note) { engine.noteOff(note); },
  mutate(kind, prompt) { void mutate(kind, prompt); }, arrange(prompt) { void arrange(prompt); }, critique() { void critique(); },
  setMode(mode) {
    cancelPending(); state.mode = mode;
    state.message = mode === 'only_in_cloud' && state.airplane ? 'Airplane mode keeps this request local.' : mode === 'only_on_device' ? 'Device only. No cloud inference.' : mode === 'only_in_cloud' ? 'Cloud arrangement selected. Local fallback remains available.' : 'Device preferred. Your groove stays responsive.';
    refresh();
  },
  setAirplane(value) { cancelPending(); state.airplane = value; state.message = value ? 'Airplane mode. Music stays here.' : 'Online routes available when configured.'; refresh(); },
  exportFile(format) { void exportFile(format); },
  save() {
    persist();
    if (state.airplane || state.mode === 'only_on_device') { state.message = 'Saved on this device.'; refresh(); return; }
    pendingSave?.abort();
    const controller = pendingSave = new AbortController();
    void saveProject(state.groove, state.arrangement ?? undefined, controller.signal).then(result => { if (controller.signal.aborted) return; state.message = result.message; refresh(); })
      .catch(error => { if (!controller.signal.aborted) announceError(error); })
      .finally(() => { if (pendingSave === controller) pendingSave = undefined; });
  },
  reset() { checkpoint(); cancelPending(); state.groove = repairGroove(createDefaultGroove()); state.arrangement = null; state.activeSection = -1; changed('Night Drive restored. A fresh starting point.'); },
  undo() {
    const previous = history.pop();
    if (!previous) return;
    cancelPending(); state.groove = previous.groove; state.arrangement = previous.arrangement; state.canUndo = history.length > 0; state.activeSection = -1; changed('Previous idea restored.');
  },
  loadSong(id) {
    const song = loadSong(id);
    checkpoint(); cancelPending();
    state.groove = repairGroove(song.groove); state.arrangement = repairArrangement(song.arrangement); state.activeSection = -1;
    changed(`${song.song.name} loaded: ${song.arrangement.sections.map(s => s.name).join(', ')}. Press Play song to hear the arrangement.`);
    engine.warm(state.arrangement);
  },
  songs: songInfos,
  setView(view) { state.view = view; refresh(); },
  selectSection(index) {
    const section = state.arrangement?.sections[index];
    if (!section) return;
    checkpoint(); state.groove = structuredClone(section.groove); state.activeSection = index;
    changed(`${section.name} · ${section.bars} bars · ${section.description}`);
  },
  getAnalyser() { return engine.getAnalyser(); }
};
const root = document.getElementById('app');
if (!root) throw new Error('PulseSketch mount element is missing.');
ui = mountUI(root, state, actions); refresh();
if ('serviceWorker' in navigator && !new URLSearchParams(location.search).has('qa')) void navigator.serviceWorker.register('/sw.js').catch(() => {});
window.addEventListener('pagehide', event => {
  transportOperation++; cancelPending(); clearTimeout(persistTimer);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({version: 2, groove: state.groove, arrangement: state.arrangement})); } catch { /* storage full */ }
  engine.dispose(); state.playing = false; state.songPlaying = false; state.step = -1;
  if (event.persisted) ui?.update(state); else ui?.destroy();
});
window.addEventListener('pageshow', event => { if (event.persisted) { engine.updateGroove(state.groove); refresh(); } });
window.addEventListener('offline', () => { state.message = 'Connection lost. The local engine keeps playing.'; refresh(); });
if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || new URLSearchParams(location.search).get('qa') === '1') {
  Object.assign(window, {__pulse: {
    getState: () => structuredClone(state), actions,
    renderWav: (groove: Groove = state.groove, options?: Parameters<typeof renderWav>[1]) => renderWav(groove, options),
    renderMidi: (groove: Groove = state.groove, options?: Parameters<typeof renderMidi>[1]) => renderMidi(groove, options),
    mutateGroove, arrangeGroove, critiqueMix, getMetrics: () => engine.getMetrics(),
    songJson: (groove: Groove = state.groove, arrangement?: Arrangement) => JSON.stringify(buildSong(buildParts(groove, {bars: 4, arrangement}), groove.master)),
    report: (json: string) => hamon.report(json), renderSong: (json: string) => hamon.song(json), loadSong,
    engine
  }});
}
