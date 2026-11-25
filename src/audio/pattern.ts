import { TRACK_IDS, type Arrangement, type Automation, type DrumVoice, type Groove, type SectionFx, type Track, type TrackId } from '../types';
import { fromFraction, isKit, spec } from './catalog';

export const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
/** General MIDI percussion numbers for the twelve engine hits. */
export const drumNotes: Record<DrumVoice, number> = {kick: 36, snare: 38, clap: 39, closed_hat: 42, open_hat: 46, crash: 49, ride: 51, tom_low: 45, tom_high: 50, rim: 37, shaker: 70, conga: 63};
export const drumKeys = Object.keys(drumNotes) as DrumVoice[];
export function drumForNote(note: number): DrumVoice {
  return drumKeys.find(key => drumNotes[key] === note) ?? drumKeys[((note % 12) + 12) % 12]!;
}
export function stepLength(groove: Groove, index: number) {
  const swing = clamp(groove.swing, 0, .75) * .5;
  return 15 / clamp(groove.bpm, 60, 180) * (index % 2 ? 1 - swing : 1 + swing);
}
export type Trigger = (track: Track, note: number, velocity: number, gate: number, drum?: DrumVoice) => void;
/** One 16th-note step of a bar-sized groove. `index` is the transport step; each track wraps at its own length. */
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
    const gate = beat * clamp(step.gate, .05, 64);
    if (isKit(track)) {
      (step.drums?.length ? step.drums : [drumForNote(step.note)]).forEach((drum, i) => emit(track, drumNotes[drum], step.vels?.[i] ?? step.velocity, gate, drum));
    } else {
      for (const note of step.notes?.length ? step.notes : [step.note]) emit(track, note, step.velocity, gate);
    }
  }
}

/** A section resolved for playback: one effective groove per bar (pages and sweeps applied). */
export interface Part { name: string; bars: number; bpm: number; swing: number; grooves: Groove[]; fx?: SectionFx; }
export interface ExportOptions {bars?: number; arrangement?: Arrangement}
const SWEEP_LEVELS = 12;
function swept(base: Groove, automation: Automation[], bar: number, bars: number) {
  if (!automation.length) return base;
  const g = structuredClone(base), f = bars > 1 ? bar / (bars - 1) : 0;
  for (const a of automation) {
    const track = g.tracks[a.track], p = spec(track.instrument)?.params.find(q => q.id === a.param);
    if (!p) continue;
    const level = Math.round((a.from + (a.to - a.from) * f) * SWEEP_LEVELS) / SWEEP_LEVELS;
    track.params[p.id] = fromFraction(p, level);
  }
  return g;
}
export function partOf(groove: Groove, bars: number, pages?: Groove[], automation: Automation[] = [], fx?: SectionFx, name = ''): Part {
  const list = pages?.length ? pages : [groove];
  return {name, bars, bpm: clamp(list[0]!.bpm, 60, 180), swing: list[0]!.swing, fx,
    grooves: Array.from({length: bars}, (_, bar) => swept(list[bar % list.length]!, automation, bar, bars))};
}
export function parts(groove: Groove, options: ExportOptions): Part[] {
  const list = options.arrangement?.sections;
  return list?.length ? list.map(s => partOf(s.groove, clamp(Math.round(s.bars), 1, 128), s.pages, s.automation, s.fx, s.name)) :
    [partOf(groove, clamp(Math.round(options.bars ?? 4), 1, 128), undefined, [], undefined, 'Groove')];
}
export const partSteps = (part: Part) => part.bars * 16;
export function partStepLength(part: Part, local: number) {
  return stepLength(part.grooves[Math.min(part.bars - 1, local >> 4)]!, local);
}
export function scanPart(part: Part, local: number, emit: Trigger) {
  scanStep(part.grooves[Math.min(part.bars - 1, local >> 4)]!, local, emit);
}

export interface FxEvent {
  kind: 'riser' | 'impact' | 'hit';
  /** Seconds after the step's start. */
  dur: number; vel: number; hit?: DrumVoice; track?: TrackId;
}
/** Transition material for one step of a section. */
export function scanFx(part: Part, local: number, emit: (e: FxEvent) => void) {
  const fx = part.fx;
  if (!fx) return;
  const total = part.bars * 16, beat = 15 / part.bpm;
  if (local === 0) {
    if (fx.impact) emit({kind: 'impact', dur: 3.2, vel: 1});
    if (fx.crash) emit({kind: 'hit', hit: 'crash', track: 'drums', dur: 0, vel: .95});
  }
  if (fx.riser && local === total - fx.riser * 16) emit({kind: 'riser', dur: fx.riser * 16 * beat, vel: .9});
  if (fx.fill && local >= total - 8) {
    const k = local - (total - 8), hits: DrumVoice[] = k < 4 ? ['snare'] : k < 6 ? ['snare', 'tom_high'] : ['snare', 'tom_low'];
    for (const hit of hits) emit({kind: 'hit', hit, track: 'drums', dur: 0, vel: .5 + k * .06});
  }
}
