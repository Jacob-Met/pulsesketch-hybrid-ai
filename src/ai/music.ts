import { chordShape, pitch, prepareArrangement, retune, voiceChord } from './harmony';
import { TRACK_IDS } from '../types';
import type { Arrangement, DrumVoice, Groove, MutationKind, Provider, TrackId } from '../types';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
function hash(input: string, seed: number) {
  let n = seed >>> 0;
  for (const char of input) n = Math.imul(n ^ char.charCodeAt(0), 16777619) >>> 0;
  return (Math.imul(n, 1664525) + 1013904223) >>> 0;
}
function intensity(prompt: string) {
  if (/\b(sparse|sparser|minimal|subtle|fewer|spacious|restrained|gentle)\b|\bless (?:dense|busy|intense)\b/i.test(prompt)) return -1;
  if (/\b(dense|denser|busy|busier|driving|intense|intensify|energetic)\b/i.test(prompt)) return 1;
  return 0;
}
export interface MutationPlan { density: number; rotation: number; degrees: number[]; brightness: number }
export function mutateLocal(original: Groove, kind: MutationKind, prompt = '', supplied?: MutationPlan): Groove {
  const g = structuredClone(original);
  const seed = g.seed = hash(kind + prompt, g.seed);
  const light = /\b(bright|brighter|open|brilliant)\b/i.test(prompt);
  const dark = /\b(dark|darker|deep|warm|soft)\b/i.test(prompt);
  const energy = intensity(prompt);
  const baseDensity = kind === 'drums' ? 7 + seed % 5 : 5 + seed % 4;
  const plan = supplied ?? {
    density: energy < 0 ? Math.round(baseDensity / 2) : energy > 0 ? Math.min(15, baseDensity + 5) : baseDensity,
    rotation: 1 + ((seed >>> 8) % 7), degrees: [0, 4, (seed >>> 12) % 7, 2, 6, 0, 3, 4],
    brightness: dark ? .19 : light ? .85 : .34 + ((seed >>> 16) % 45) / 100
  };
  retune(g, prompt);
  const trackId = { bass: 'bass', drums: 'drums', chords: 'pad', patch: 'synth', variation: 'synth' }[kind] as TrackId;
  const track = g.tracks[trackId];
  if (kind === 'patch') {
    Object.assign(track.patch, { oscillator: 'sawtooth', cutoff: Math.round(350 + plan.brightness * 4700),
      resonance: 1.2 + plan.brightness * 4, attack: .035 + plan.rotation * .003,
      decay: .23 + plan.density * .014, sustain: .63, chorus: .14 + plan.brightness * .25, detune: 7 });
    return g;
  }
  if (kind === 'bass') track.patch.cutoff = Math.round(240 + plan.brightness * 2300);
  let voiceIndex = 0;
  const shape = chordShape(prompt) ?? {intervals:[0,2,4], chromatic:false};
  let previousChord: number[] = [];
  const gate = /\b(staccato|plucky|short)\b/i.test(prompt) ? .32 :
    /\b(legato|sustained|long)\b/i.test(prompt) ? .96 : kind === 'bass' ? .58 : .71;
  track.steps.forEach((step, i) => {
    const density = Math.min(plan.density, track.length);
    const hit = ((i + plan.rotation) * density) % track.length < density;
    if (kind === 'drums') {
      const voices: DrumVoice[] = (step.active ? step.drums ?? [] : []).filter(v => v !== 'closedHat' && v !== 'openHat');
      if (hit) voices.push(i % 8 === 6 ? 'openHat' : 'closedHat');
      step.drums = voices;
      step.active = voices.length > 0;
      if (hit && voices.length === 1) {
        step.velocity = i % 2 ? .30 + (seed % 12) / 100 : .64;
        step.probability = i % 2 ? .83 : 1;
      }
      return;
    }
    if (kind === 'chords') {
      step.active = i % 4 === 0;
      const degree = plan.degrees[Math.floor(i / 4) % plan.degrees.length];
      if (step.active) previousChord = voiceChord(g, degree, shape, previousChord);
      step.notes = [...previousChord];
      step.note = step.notes[0];
      step.gate = .95;
      step.velocity = i === 0 ? .78 : .66;
    } else {
      step.active = hit;
      step.note = pitch(g, plan.degrees[voiceIndex % plan.degrees.length], kind === 'bass' ? 3 : 5);
      delete step.notes;
      if (hit) voiceIndex++;
      step.gate = gate;
      step.velocity = i % 4 === 0 ? .94 : .57 + ((seed >>> (i % 16)) % 21) / 100;
    }
    step.probability = 1;
  });
  return g;
}

export interface SectionPlan { name: string; bars: number; energy: number; description: string; tracks: TrackId[]; degrees: number[] }
export function buildArrangement(g: Groove, title: string, plans: SectionPlan[], notes: string[], source: Provider): Arrangement {
  return { title, notes, source, sections: plans.map(plan => {
    const section = structuredClone(g);
    for (const id of TRACK_IDS) {
      const t = section.tracks[id];
      t.solo = false;
      t.muted = !plan.tracks.includes(id) || g.tracks[id].muted;
      t.volume = clamp(t.volume * (.66 + .34 * plan.energy), 0, 1);
    }
    const lead = section.tracks.synth;
    if (plan.degrees.length) {
      const spacing = plan.energy < .52 ? 8 : 4;
      let i = 0;
      for (let n = 0; n < lead.length; n++) {
        if (n % spacing !== 2) continue;
        const step = lead.steps[n];
        step.active = true;
        step.note = pitch(g, plan.degrees[i++ % plan.degrees.length], 5);
        delete step.notes;
        step.velocity = .4 + .35 * plan.energy;
        step.gate = .68;
        step.probability = 1;
      }
    }
    return { name: plan.name, bars: plan.bars, energy: plan.energy, description: plan.description, groove: section };
  }) };
}
export function arrangeLocal(original: Groove, prompt = ''): Arrangement {
  const g = prepareArrangement(original, prompt);
  const plans: SectionPlan[] = [
    {name:'Intro',bars:4,energy:.28,description:'Let the pad establish the tonic over a sparse pulse.',tracks:['pad','drums'],degrees:[]},
    {name:'Verse',bars:8,energy:.62,description:'Bring in the bass and a short answering lead.',tracks:['drums','bass','synth'],degrees:[2,4,1,0]},
    {name:'Drop',bars:8,energy:1,description:'Open all four voices with a rising counterline.',tracks:[...TRACK_IDS],degrees:[0,2,4,6]},
    {name:'Bridge',bars:4,energy:.48,description:'Leave the kick out and suspend the harmony.',tracks:['pad','synth'],degrees:[6,4,3,2]},
    {name:'Outro',bars:4,energy:.24,description:'Return to the pad and bass for the final phrase.',tracks:['bass','pad'],degrees:[]}
  ];
  const direction = intensity(prompt);
  for (const plan of plans) {
    if (direction < 0) plan.energy *= .72;
    if (direction > 0) plan.energy = Math.min(1, plan.energy * 1.25 + .08);
  }
  return buildArrangement(g, g.name + ' / Night session', plans,
    ['The arrangement follows the current key and per-track loop lengths.'], 'local');
}
export function critiqueLocal(g: Groove): string[] {
  const bass = g.tracks.bass;
  const drum = g.tracks.drums;
  let overlap = 0, kicks = 0;
  for (let i = 0; i < 16; i++) {
    const beat = drum.steps[i % drum.length], low = bass.steps[i % bass.length];
    if (!drum.muted && beat.active && beat.drums?.includes('kick')) {
      kicks++;
      if (!bass.muted && low.active) overlap++;
    }
  }
  const pad = g.tracks.pad;
  const peaks = TRACK_IDS.filter(id => !g.tracks[id].muted && g.tracks[id].volume > .8);
  return [kicks ? overlap + ' of ' + kicks + ' kick steps share a bass attack. ' + (overlap ? 'Shorten bass gates to give the kick transient room.' : 'The kick and bass have distinct attacks.') : 'No active programmed kicks in this cycle. Check the low end against a reference pulse.',
    'Pad cutoff is ' + Math.round(pad.patch.cutoff) + ' Hz with a ' + pad.patch.release.toFixed(2) + ' s release. ' + (pad.patch.release > .7 ? 'Shorten the release if adjacent chords blur.' : 'Listen for separation as chord voicings change.'),
    peaks.length ? 'High channel levels on ' + peaks.join(', ') + '. Compare the full mix with these channels trimmed.' : 'Channel levels leave room for accents. Recheck headroom during the densest section.'];
}
