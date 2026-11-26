import type { Arrangement, Groove, TrackId } from '../types';
import { clamp, drumForNote, scanStep, stepLength } from './pattern';
import { createRack, type Release } from './voices';
export {renderWav, renderMidi} from './exports';

export function createAudioEngine(onStep?: (step: number, time: number) => void) {
  let ctx: AudioContext | null = null, rack: ReturnType<typeof createRack> | null = null, groove: Groove | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined, epoch = 0, next = 0, index = 0;
  let parts: {groove: Groove; steps: number}[] = [], totalSteps = 0;
  const pending = new Set<ReturnType<typeof setTimeout>>();
  const held = new Map<number, Release>();
  const metrics = {scheduledSteps: 0, lateSteps: 0, triggeredVoices: 0, activeSection: -1};
  function init() {
    ctx ??= new AudioContext({latencyHint: 'interactive'});
    rack ??= createRack(ctx);
    return {audio: ctx, instruments: rack};
  }
  function tick() {
    if (!ctx || !rack || !groove || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    while (next < now + .105) {
      const when = next, step = index++;
      let g = groove, local = step, section = -1;
      if (totalSteps) {
        local %= totalSteps;
        for (const part of parts) {
          section++;
          if (local < part.steps) {g = part.groove; break;}
          local -= part.steps;
        }
      }
      next += stepLength(g, local);
      if (when < now - .005) {metrics.lateSteps++; continue;}
      metrics.scheduledSteps++;
      scanStep(g, local, (track, note, vel, gate, drum) => {
        if (drum) rack!.drum(track, drum, vel, when); else rack!.pitched(track, note, vel, when, gate);
        metrics.triggeredVoices++;
      });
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
    for (const note of held.keys()) noteOff(note);
    rack?.disconnect(); rack = null; metrics.activeSection = -1;
  }
  return {
    async start(g: Groove) {
      groove = g;
      if (ticker !== undefined) return;
      const myEpoch = ++epoch, {audio} = init();
      if (audio.state !== 'running') await audio.resume();
      if (myEpoch !== epoch) return;
      next = audio.currentTime + .035; index = 0;
      tick(); ticker = setInterval(tick, 22);
    },
    stop,
    updateGroove(g: Groove) {groove = g;},
    setArrangement(a: Arrangement | null) {
      parts = a?.sections.map(s => ({groove: s.groove, steps: clamp(Math.round(s.bars), 1, 128) * 16})) ?? [];
      totalSteps = parts.reduce((n, p) => n + p.steps, 0);
    },
    noteOn(id: TrackId, note: number, velocity = .85) {
      if (!groove) return;
      const track = groove.tracks[id];
      if (track.muted || (Object.values(groove.tracks).some(t => t.solo) && !track.solo)) return;
      const {audio, instruments} = init();
      if (audio.state !== 'running') void audio.resume().catch(() => {});
      noteOff(note);
      const t = audio.currentTime + .004;
      if (id === 'drums') instruments.drum(track, drumForNote(note), velocity, t);
      else held.set(note, instruments.pitched(track, note, velocity, t));
    },
    noteOff,
    getStereo: () => rack?.stereo ?? [],
    getAnalyser: () => rack?.analyser ?? null,
    getMetrics: () => ({...metrics, ...(rack?.stats ?? {activeVoices: 0, peakVoices: 0, endedVoices: 0})}),
    dispose() {stop(); if (ctx && ctx.state !== 'closed') void ctx.close(); ctx = null;}
  };
}
