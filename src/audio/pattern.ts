import { TRACK_IDS, type Arrangement, type DrumVoice, type Groove, type Track } from '../types';

export const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
export const drumNotes: Record<DrumVoice, number> = {kick: 36, snare: 38, clap: 39, closedHat: 42, openHat: 46, rim: 37};
export const drumKeys = Object.keys(drumNotes) as DrumVoice[];
export function drumForNote(note: number): DrumVoice {
  return drumKeys.find(key => drumNotes[key] === note) ?? drumKeys[((note % 6) + 6) % 6]!;
}
export function stepLength(groove: Groove, index: number) {
  const swing = clamp(groove.swing, 0, .75) * .5;
  return 15 / clamp(groove.bpm, 60, 180) * (index % 2 ? 1 - swing : 1 + swing);
}
export type Trigger = (track: Track, note: number, velocity: number, gate: number, drum?: DrumVoice) => void;
export function scanStep(groove: Groove, index: number, emit: Trigger) {
  const solo = TRACK_IDS.some(id => groove.tracks[id].solo);
  const beat = 15 / clamp(groove.bpm, 60, 180);
  for (let t = 0; t < TRACK_IDS.length; t++) {
    const track = groove.tracks[TRACK_IDS[t]!];
    const step = track.steps[index % Math.max(1, track.length)];
    if (!step?.active || track.muted || (solo && !track.solo)) continue;
    let hash = (groove.seed ^ Math.imul(index + 1, 0x9e3779b9) ^ Math.imul(t + 1, 0x85ebca6b)) | 0;
    hash = Math.imul(hash ^ hash >>> 16, 0x21f0aaad);
    hash = Math.imul(hash ^ hash >>> 15, 0x735a2d97);
    if (((hash ^ hash >>> 15) >>> 0) / 4294967296 >= step.probability || step.velocity <= 0 || track.volume <= 0) continue;
    const gate = beat * clamp(step.gate, .05, 16);
    if (track.id === 'drums') {
      for (const drum of step.drums?.length ? step.drums : [drumForNote(step.note)]) emit(track, drumNotes[drum], step.velocity, gate, drum);
    } else {
      for (const note of step.notes?.length ? step.notes : [step.note]) emit(track, note, step.velocity, gate);
    }
  }
}
export interface ExportOptions {bars?: number; arrangement?: Arrangement}
export function sections(groove: Groove, options: ExportOptions) {
  const list = options.arrangement?.sections;
  return list?.length ? list.map(s => ({groove: s.groove, bars: clamp(Math.round(s.bars), 1, 128)})) :
    [{groove, bars: clamp(Math.round(options.bars ?? 4), 1, 128)}];
}
