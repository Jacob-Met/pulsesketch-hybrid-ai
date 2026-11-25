import { TRACK_IDS, type Arrangement, type Groove, type Track, type TrackId } from '../types';
import { createBank, layerGain, layerOf, type Bank, type Need } from './bank';
import { fxInstrument, isKit, paramsKey, spec } from './catalog';
import type { Hamon } from './hamon';
import { createMixer, type Mixer } from './mixer';
import { clamp, drumForNote, partSteps, partStepLength, parts as buildPartsOf, scanFx, scanPart, scanStep, stepLength, type Part } from './pattern';
export {renderWav, renderMidi} from './exports';

export interface Planned { need: Need; track: TrackId; t: number; }
const KEYBOARD = {low: 48, high: 76};
const holdSeconds = (track: Track) => spec(track.instrument)?.role === 'pad' ? 3.2 : 1.25;
const need = (track: Track, midi: number, vel: number, dur: number): Need => ({kind: 'note', inst: track.instrument, params: track.params, midi, layer: layerOf(vel), dur});
const hitNeed = (track: Track, hit: string, vel: number): Need => ({kind: 'hit', inst: track.instrument, params: track.params, hit, layer: layerOf(vel)});
const fxNeed = (kind: 'riser' | 'impact', dur: number): Need => ({kind: 'note', inst: fxInstrument(kind), params: {}, midi: kind === 'riser' ? 60 : 36, layer: 2, dur, exact: true});

/** Every render a groove needs, ignoring probability so the cache covers the whole pattern. */
export function needsOfGroove(g: Groove, t0 = 0, out: Planned[] = []) {
  const beat = 15 / clamp(g.bpm, 60, 180);
  for (const id of TRACK_IDS) {
    const track = g.tracks[id];
    if (track.muted) continue;
    for (const step of track.steps.slice(0, track.length)) {
      if (!step.active) continue;
      if (isKit(track)) (step.drums?.length ? step.drums : [drumForNote(step.note)]).forEach((hit, i) => out.push({need: hitNeed(track, hit, step.vels?.[i] ?? step.velocity), track: id, t: t0}));
      else for (const n of step.notes?.length ? step.notes : [step.note]) out.push({need: need(track, n, step.velocity, step.gate * beat), track: id, t: t0});
    }
  }
  return out;
}
export function needsOfParts(list: Part[]) {
  const out: Planned[] = [];
  let t = 0;
  for (const part of list) {
    const bar = 240 / part.bpm;
    part.grooves.forEach((g, i) => needsOfGroove(g, t + i * bar, out));
    scanFxNeeds(part, t, out);
    t += part.bars * bar;
  }
  return out;
}
function scanFxNeeds(part: Part, t0: number, out: Planned[]) {
  const first = part.grooves[0]!, drums = first.tracks.drums;
  for (let s = 0; s < part.bars * 16; s++) scanFx(part, s, e => {
    if (e.kind === 'hit') out.push({need: hitNeed(drums, e.hit!, e.vel), track: 'drums', t: t0});
    else out.push({need: fxNeed(e.kind, e.dur), track: 'perc', t: t0 + s * 15 / part.bpm});
  });
}

export function createAudioEngine(onStep: ((step: number, time: number) => void) | undefined, hamon: Hamon) {
  let ctx: AudioContext | null = null, mixer: Mixer | null = null, bank: Bank | null = null, ir: AudioBuffer | null = null, irPending: Promise<void> | null = null;
  let groove: Groove | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined, epoch = 0, next = 0, index = 0;
  let list: Part[] = [], totalSteps = 0, starts: number[] = [];
  let prepareTimer: ReturnType<typeof setTimeout> | undefined, keyboardTimer: ReturnType<typeof setTimeout> | undefined;
  const tags: Partial<Record<TrackId, string>> = {};
  const pending = new Set<ReturnType<typeof setTimeout>>();
  const held = new Map<number, (when: number) => void>();
  const metrics = {scheduledSteps: 0, lateSteps: 0, triggeredVoices: 0, missedNotes: 0, activeSection: -1, startGateMs: 0, cacheReadyMs: 0, activeVoices: 0, peakVoices: 0};
  let listener: (() => void) | undefined;

  function init() {
    if (!ctx) {
      ctx = new AudioContext({latencyHint: 'interactive'});
      bank = createBank(ctx, hamon);
      bank.onChange(() => listener?.());
      const rate = ctx.sampleRate, c = ctx;
      irPending = hamon.hallIr(rate, 2.8, 7).then(data => {
        const frames = data.length >> 1, b = c.createBuffer(2, frames, rate), l = new Float32Array(frames), r = new Float32Array(frames);
        for (let i = 0; i < frames; i++) { l[i] = data[2 * i]!; r[i] = data[2 * i + 1]!; }
        b.copyToChannel(l, 0); b.copyToChannel(r, 1); ir = b;
      }).catch(() => {});
    }
    return {audio: ctx, bank: bank!};
  }
  function plan(): Planned[] {
    if (totalSteps) return needsOfParts(list);
    return groove ? needsOfGroove(groove) : [];
  }
  function submit(items: Planned[], base: number, live = false) {
    const {bank: b} = init();
    const seen = new Set<string>();
    for (const p of items) {
      const tag = p.track + '|' + p.need.inst + '|' + paramsKey(p.need.params);
      if (live && tags[p.track] !== tag) {
        // The knob moved: renders still queued for the old settings are stale.
        if (tags[p.track] !== undefined) hamon.cancel(t => t.startsWith(p.track + '|') && t !== tag);
        tags[p.track] = tag;
      }
      const key = tag + '|' + JSON.stringify(p.need);
      if (seen.has(key)) continue;
      seen.add(key);
      b.request(p.need, base + p.t, tag);
    }
    return items.map(p => p.need);
  }
  /** Start rendering what the current groove or song needs, in the order it will be heard. */
  function prepare(background = false) {
    clearTimeout(prepareTimer);
    prepareTimer = setTimeout(() => { submit(plan(), background ? 1000 : 0, !totalSteps); prepareKeyboard(); }, background ? 150 : 40);
  }
  function prepareKeyboard() {
    clearTimeout(keyboardTimer);
    keyboardTimer = setTimeout(() => {
      if (!groove) return;
      const {bank: b} = init(), track = groove.tracks[focused];
      const tag = focused + '|' + track.instrument + '|' + paramsKey(track.params);
      if (isKit(track)) ['kick', 'snare', 'closed_hat', 'open_hat', 'clap', 'crash', 'ride', 'tom_low', 'tom_high', 'rim', 'shaker', 'conga'].forEach((h, i) => b.request(hitNeed(track, h, .7), 2000 + i, tag));
      else for (let m = KEYBOARD.low; m <= KEYBOARD.high; m++) b.request(need(track, m, .7, holdSeconds(track)), 2000 + Math.abs(m - 60), tag);
    }, 220);
  }
  let focused: TrackId = 'lead';

  function voice(track: Track, id: TrackId, n: Need, vel: number, when: number, gate?: number): ((at: number) => void) | undefined {
    const {bank: b} = init(), buf = b.get(n);
    if (!buf || !ctx || !mixer) { metrics.missedNotes++; return; }
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    g.gain.value = layerGain(vel, n.layer) * (n.kind === 'note' ? 1 : 1);
    src.connect(g).connect(mixer.input(id));
    src.start(Math.max(when, ctx.currentTime));
    metrics.triggeredVoices++; metrics.activeVoices++; metrics.peakVoices = Math.max(metrics.peakVoices, metrics.activeVoices);
    src.onended = () => { src.disconnect(); g.disconnect(); metrics.activeVoices--; };
    void gate; void track;
    return at => { g.gain.cancelScheduledValues(at); g.gain.setTargetAtTime(0, at, .04); try { src.stop(at + .3); } catch { /* ended */ } };
  }
  function stepNow(part: Part | null, local: number, when: number, g: Groove, step: number) {
    if (!mixer) return;
    mixer.apply(g, when);
    const emit = (track: Track, note: number, vel: number, gate: number, drum?: string) => {
      if (drum === 'kick') mixer!.kick(when);
      voice(track, track.id, drum ? hitNeed(track, drum, vel) : need(track, note, vel, gate), vel, when, gate);
    };
    if (part) {
      scanPart(part, local, emit);
      scanFx(part, local, e => {
        if (e.kind === 'hit') voice(g.tracks.drums, 'drums', hitNeed(g.tracks.drums, e.hit!, e.vel), e.vel, when);
        else voice(g.tracks.perc, 'perc', fxNeed(e.kind, e.dur), e.vel, when);
      });
    } else scanStep(g, step, emit);
  }
  function tick() {
    if (!ctx || !mixer || !groove || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    while (next < now + .105) {
      const when = next, step = index++;
      let g = groove, local = step, section = -1, part: Part | null = null, len: number;
      if (totalSteps) {
        local %= totalSteps;
        for (const p of list) {
          section++;
          if (local < partSteps(p)) { part = p; break; }
          local -= partSteps(p);
        }
        part ??= list[0]!;
        g = part.grooves[Math.min(part.bars - 1, local >> 4)]!;
        len = partStepLength(part, local);
      } else len = stepLength(g, local);
      next += len;
      if (when < now - .005) {metrics.lateSteps++; continue;}
      metrics.scheduledSteps++;
      stepNow(part, local, when, g, local);
      if (onStep || totalSteps) {
        const token = setTimeout(() => {pending.delete(token); metrics.activeSection = section; onStep?.(step, when);}, Math.max(0, (when - now) * 1000));
        pending.add(token);
      }
    }
  }
  function noteOff(note: number) {
    if (ctx) held.get(note)?.(ctx.currentTime + .004);
    held.delete(note);
  }
  function stop() {
    epoch++;
    clearInterval(ticker); ticker = undefined;
    for (const t of pending) clearTimeout(t);
    pending.clear();
    for (const note of [...held.keys()]) noteOff(note);
    mixer?.disconnect(); mixer = null; metrics.activeSection = -1;
  }
  async function ensureMixer() {
    const {audio} = init();
    if (!mixer) { await irPending; mixer = createMixer(audio, ir, groove?.bpm ?? 120); if (groove) mixer.apply(groove); }
    return mixer;
  }
  return {
    async start(g: Groove) {
      groove = g;
      if (ticker !== undefined) return;
      const myEpoch = ++epoch, begun = performance.now(), {audio, bank: b} = init();
      await ensureMixer();
      if (audio.state !== 'running') await audio.resume();
      if (myEpoch !== epoch) return;
      // Wait for the opening of the song (two bars), never longer than two seconds, then play; the rest keeps rendering ahead of the playhead.
      const items = plan(), first = items.filter(p => p.t < 2 * 240 / g.bpm + .01);
      submit(items, 0, !totalSteps);
      const gate = await b.whenReady(first.map(p => p.need), 2000);
      if (myEpoch !== epoch) return;
      metrics.startGateMs = Math.round(gate.ms);
      void b.whenReady(items.map(p => p.need), 20000).then(r => { metrics.cacheReadyMs = Math.round(performance.now() - begun); void r; });
      await ensureMixer();
      next = audio.currentTime + .035; index = 0;
      tick(); ticker = setInterval(tick, 22);
    },
    stop,
    updateGroove(g: Groove) { groove = g; mixer?.apply(g); if (ticker !== undefined || ctx) prepare(ticker === undefined); },
    setArrangement(a: Arrangement | null, bars = 4) {
      list = a ? buildPartsOf(groove ?? a.sections[0]!.groove, {arrangement: a, bars}) : [];
      totalSteps = list.reduce((n, p) => n + partSteps(p), 0);
      if (a) prepare(ticker === undefined);
    },
    /** Pre-render in the background so Play is instant. */
    prepare: () => { if (groove) prepare(true); },
    /** Render a whole arrangement ahead of time, in the order it will be heard. */
    warm(a: Arrangement) { if (groove) submit(needsOfParts(buildPartsOf(groove, {arrangement: a})), 500); },
    focus(id: TrackId) { focused = id; prepareKeyboard(); },
    noteOn(id: TrackId, note: number, velocity = .85) {
      if (!groove) return;
      const track = groove.tracks[id];
      if (track.muted || (Object.values(groove.tracks).some(t => t.solo) && !track.solo)) return;
      const {audio, bank: b} = init();
      if (audio.state !== 'running') void audio.resume().catch(() => {});
      noteOff(note);
      const n = isKit(track) ? hitNeed(track, drumForNote(note), velocity) : need(track, note, .7, holdSeconds(track));
      void ensureMixer().then(m => {
        const play = () => {
          m.apply(groove!);
          if (n.kind === 'hit' && n.hit === 'kick') m.kick(audio.currentTime);
          const release = voice(track, id, n, velocity, audio.currentTime + .004);
          if (release && n.kind === 'note') held.set(note, release);
        };
        if (b.get(n)) play();
        else { b.request(n, -5, id + '|live'); void b.whenReady([n], 800).then(r => { if (r.ok) play(); }); }
      });
    },
    noteOff,
    getAnalyser: () => mixer?.analyser ?? null,
    getMetrics: () => ({...metrics, cached: bank?.cached ?? 0, pendingRenders: bank?.pending ?? 0, renderMs: hamon.stats.renderMs, rendered: hamon.stats.rendered}),
    sound() { return {cached: bank?.cached ?? 0, pending: bank?.pending ?? 0}; },
    onSound(fn: () => void) { listener = fn; },
    getBank: () => bank,
    getContext: () => ctx,
    dispose() { stop(); clearTimeout(prepareTimer); clearTimeout(keyboardTimer); if (ctx && ctx.state !== 'closed') void ctx.close(); ctx = null; bank = null; }
  };
}
