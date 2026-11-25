import { chordShape, pitch, prepareArrangement, retune, voiceChord } from './harmony';
import { TRACK_IDS } from '../types';
import type { Arrangement, DrumVoice, Groove, MutationKind, Provider, SectionFx, Track, TrackId } from '../types';
import { fromFraction, isKit, spec, toFraction } from '../audio/catalog';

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
/** A direction that names a part of the song ("bassline", "drums", "lead") steers the change to that part. */
const PARTS: [TrackId, RegExp][] = [
  ['bass', /\b(?:bass(?:line)?|sub[- ]?bass|low[- ]end)\b/i],
  ['drums', /\b(?:drums?|beats?|kicks?|snares?|hi-?hats?|hats?|rhythm|groove section)\b/i],
  ['lead', /\b(?:lead|melody|melodic|top[- ]line|hook)\b/i],
  ['keys', /\b(?:chords?|keys?|piano|rhodes|koto|harmony)\b/i],
  ['pad', /\b(?:pads?|atmos(?:phere)?|strings?|wash|drone)\b/i],
  ['perc', /\b(?:perc(?:ussion)?|shakers?|congas?|rim ?shots?|fx)\b/i]
];
export function namedPart(prompt: string): TrackId | undefined {
  let best: TrackId | undefined, at = Infinity;
  for (const [id, re] of PARTS) { const m = re.exec(prompt); if (m && m.index < at) { best = id; at = m.index; } }
  return best;
}
const defaultPart: Record<MutationKind, TrackId> = {bass: 'bass', drums: 'drums', chords: 'keys', patch: 'lead', variation: 'lead'};
export interface MutationPlan { density: number; rotation: number; degrees: number[]; brightness: number; part?: TrackId }

/** Move an instrument's own parameters: brightness-like ones follow the plan, the rest follow the wording. */
export function shapeParams(track: Track, plan: MutationPlan, prompt: string, seed: number) {
  const s = spec(track.instrument);
  if (!s) return;
  const short = /\b(short|tight|plucky|staccato|snappy)\b/i.test(prompt), long = /\b(long|legato|sustain(?:ed)?|wash|swell|slow)\b/i.test(prompt);
  for (const p of s.params) {
    const now = toFraction(p, track.params[p.id] ?? p.default);
    let f = now;
    if (/cutoff|tone|bright|filter|lowpass/.test(p.id)) f = plan.brightness;
    else if (/reso|^q$/.test(p.id)) f = .25 + plan.brightness * .5;
    else if (/attack/.test(p.id)) f = short ? .03 : long ? .55 : .08 + (plan.rotation % 5) * .04;
    else if (/release|decay|ring/.test(p.id)) f = short ? .1 : long ? .7 : clamp(.5 - plan.density * .02, .12, .6);
    else if (/drive|crunch|saturat/.test(p.id)) f = intensity(prompt) > 0 ? .65 : .2;
    else if (/chorus|stereo|width|spread/.test(p.id)) f = .3 + ((seed >>> 20) % 40) / 100;
    else if (/glide|scoop/.test(p.id)) f = ((seed >>> 18) % 100) / 220;
    track.params[p.id] = fromFraction(p, clamp(f, 0, 1));
  }
}
export function mutateLocal(original: Groove, kind: MutationKind, prompt = '', supplied?: MutationPlan): Groove {
  const g = structuredClone(original);
  const seed = g.seed = hash(kind + prompt, g.seed);
  const light = /\b(bright|brighter|open|brilliant)\b/i.test(prompt);
  const dark = /\b(dark|darker|deep|warm|soft)\b/i.test(prompt);
  const energy = intensity(prompt);
  const part = supplied?.part ?? namedPart(prompt) ?? defaultPart[kind];
  const baseDensity = part === 'drums' || part === 'perc' ? 7 + seed % 5 : 5 + seed % 4;
  const plan = supplied ?? {
    density: energy < 0 ? Math.round(baseDensity / 2) : energy > 0 ? Math.min(15, baseDensity + 5) : baseDensity,
    rotation: 1 + ((seed >>> 8) % 7), degrees: [0, 4, (seed >>> 12) % 7, 2, 6, 0, 3, 4],
    brightness: dark ? .19 : light ? .85 : .34 + ((seed >>> 16) % 45) / 100
  };
  retune(g, prompt);
  const track = g.tracks[part];
  if (kind === 'patch') { shapeParams(track, plan, prompt, seed); return g; }
  if (dark || light || kind === 'bass') shapeParams(track, plan, prompt, seed);
  const gate = /\b(staccato|plucky|short)\b/i.test(prompt) ? 1 :
    /\b(legato|sustained|long)\b/i.test(prompt) ? 3.8 : part === 'bass' ? 1.6 : 2.4;
  if (part === 'drums' && isKit(track)) return drumPass(g, track, plan, seed);
  if (part === 'perc' && isKit(track)) return percPass(g, track, plan, seed);
  if (part === 'keys' || part === 'pad') return chordPass(g, part, prompt, plan);
  let voiceIndex = 0;
  track.steps.forEach((step, i) => {
    const density = Math.min(plan.density, track.length);
    const hit = ((i + plan.rotation) * density) % track.length < density;
    step.active = hit;
    step.note = pitch(g, plan.degrees[voiceIndex % plan.degrees.length], part === 'bass' ? 3 : 5);
    delete step.notes; delete step.drums; delete step.vels;
    if (hit) voiceIndex++;
    step.gate = gate;
    step.velocity = i % 4 === 0 ? .94 : .57 + ((seed >>> (i % 16)) % 21) / 100;
    step.probability = 1;
  });
  return g;
}
function drumPass(g: Groove, track: Track, plan: MutationPlan, seed: number) {
  track.steps.forEach((step, i) => {
    const density = Math.min(plan.density, track.length);
    const hit = ((i + plan.rotation) * density) % track.length < density;
    const keep = (step.active ? step.drums ?? [] : []).map((d, k) => [d, step.vels?.[k] ?? step.velocity] as const).filter(([v]) => v !== 'closed_hat' && v !== 'open_hat');
    const voices: DrumVoice[] = keep.map(([v]) => v), vels = keep.map(([, v]) => v);
    if (hit) { voices.push(i % 8 === 6 ? 'open_hat' : 'closed_hat'); vels.push(i % 2 ? .30 + (seed % 12) / 100 : .64); }
    step.drums = voices; step.vels = vels;
    step.active = voices.length > 0;
    if (hit && voices.length === 1) { step.velocity = vels[0]!; step.probability = i % 2 ? .83 : 1; }
    else if (voices.length) step.velocity = Math.max(...vels);
  });
  return g;
}
function percPass(g: Groove, track: Track, plan: MutationPlan, seed: number) {
  track.steps.forEach((step, i) => {
    const density = Math.min(plan.density, track.length);
    const hit = ((i + plan.rotation) * density) % track.length < density;
    const voice: DrumVoice = i % 4 === 3 && (seed >>> i) % 3 === 0 ? 'conga' : 'shaker';
    step.active = hit; step.drums = hit ? [voice] : []; step.vels = hit ? [voice === 'conga' ? .6 : .35 + (i % 2) * .2] : [];
    step.velocity = step.vels[0] ?? .5; step.probability = 1; step.gate = .3;
  });
  return g;
}
function chordPass(g: Groove, part: 'keys' | 'pad', prompt: string, plan: MutationPlan) {
  const track = g.tracks[part], shape = chordShape(prompt) ?? {intervals: [0, 2, 4], chromatic: false};
  const every = part === 'pad' ? 8 : 4;
  let previous: number[] = [];
  track.steps.forEach((step, i) => {
    step.active = i % every === 0;
    const degree = plan.degrees[Math.floor(i / every) % plan.degrees.length];
    if (step.active) previous = voiceChord(g, degree, shape, previous);
    step.notes = [...previous];
    step.note = step.notes[0];
    step.gate = part === 'pad' ? every - .5 : 3;
    step.velocity = i === 0 ? .78 : .66;
    step.probability = 1;
    delete step.drums; delete step.vels;
  });
  return g;
}

export interface SectionPlan { name: string; bars: number; energy: number; description: string; tracks: TrackId[]; degrees: number[]; fx?: SectionFx; strip?: boolean }
const SWEEPABLE = /cutoff|tone|bright|filter/;
export function buildArrangement(g: Groove, title: string, plans: SectionPlan[], notes: string[], source: Provider): Arrangement {
  return { title, notes, source, sections: plans.map(plan => {
    const section = structuredClone(g);
    for (const id of TRACK_IDS) {
      const t = section.tracks[id];
      t.solo = false;
      t.muted = !plan.tracks.includes(id) || g.tracks[id].muted;
      t.volume = clamp(t.volume * (.66 + .34 * plan.energy), 0, 1);
      // Quiet sections open up space: more reverb, a darker filter; the loudest ones close it up.
      t.reverb = clamp(t.reverb + (.5 - plan.energy) * .3, 0, 1);
      if (id !== 'drums' && !isKit(t)) {
        const p = spec(t.instrument)?.params.find(q => SWEEPABLE.test(q.id));
        if (p) t.params[p.id] = fromFraction(p, clamp(toFraction(p, t.params[p.id] ?? p.default) * (.55 + .45 * plan.energy), 0, 1));
      }
    }
    if (plan.strip) {
      // A breakdown: the kick and snare leave, the hats stay.
      for (const step of section.tracks.drums.steps) {
        if (!step.drums) continue;
        const keep = step.drums.map((d, k) => [d, step.vels?.[k] ?? step.velocity] as const).filter(([d]) => !['kick', 'snare', 'clap'].includes(d));
        step.drums = keep.map(([d]) => d); step.vels = keep.map(([, v]) => v); step.active = step.drums.length > 0;
      }
    }
    const lead = section.tracks.lead;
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
        step.gate = 2.4;
        step.probability = 1;
      }
    }
    return { name: plan.name, bars: plan.bars, energy: plan.energy, description: plan.description, groove: section, fx: plan.fx };
  }) };
}
export function arrangeLocal(original: Groove, prompt = ''): Arrangement {
  const g = prepareArrangement(original, prompt);
  const plans: SectionPlan[] = [
    {name:'Intro',bars:4,energy:.28,description:'Pad and keys set the harmony over a hat-only pulse.',tracks:['pad','keys','drums','perc'],degrees:[],strip:true,fx:{fill:true}},
    {name:'Verse',bars:8,energy:.62,description:'Bring in the bass and a short answering lead; a riser pulls into the drop.',tracks:['drums','bass','keys','lead','pad'],degrees:[2,4,1,0],fx:{riser:1,fill:true}},
    {name:'Drop',bars:8,energy:1,description:'Open every voice with a rising counterline; impact and crash on the downbeat.',tracks:[...TRACK_IDS],degrees:[0,2,4,6],fx:{impact:true,crash:true}},
    {name:'Bridge',bars:4,energy:.42,description:'Strip back to pad, keys and lead and let the room open up.',tracks:['pad','keys','lead'],degrees:[6,4,3,2],fx:{riser:1}},
    {name:'Outro',bars:4,energy:.24,description:'Return to the bass and pad for the final phrase.',tracks:['bass','pad','keys'],degrees:[],fx:{crash:true}}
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
  const pad = g.tracks.pad, padName = spec(pad.instrument)?.name ?? pad.instrument;
  const release = pad.params.release ?? pad.params.decay;
  const peaks = TRACK_IDS.filter(id => !g.tracks[id].muted && g.tracks[id].volume > .8);
  const heavyDuck = bass.duck < .2 && !bass.muted;
  return [kicks ? overlap + ' of ' + kicks + ' kick steps share a bass attack. ' + (overlap ? (heavyDuck ? 'Raise the bass duck so the kick punches through, or shorten bass gates.' : 'Shorten bass gates to give the kick transient room.') : 'The kick and bass have distinct attacks.') : 'No active programmed kicks in this cycle. Check the low end against a reference pulse.',
    padName + ' sits on the pad track' + (release !== undefined ? ' with a ' + release.toFixed(2) + ' s release. ' + (release > .7 ? 'Shorten the release if adjacent chords blur.' : 'Listen for separation as chord voicings change.') : '. Listen for separation as chord voicings change.') + ' Reverb send is ' + Math.round(pad.reverb * 100) + '%.',
    peaks.length ? 'High channel levels on ' + peaks.join(', ') + '. Compare the full mix with these channels trimmed.' : 'Channel levels leave room for accents. Recheck headroom during the densest section.'];
}
