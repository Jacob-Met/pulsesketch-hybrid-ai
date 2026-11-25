// Four built-in songs. Each is a full arrangement (Intro, Verse, Drop, Bridge, Outro) whose sections differ in
// density, filter, space and instrumentation, with risers into the drop and an impact plus crash on its downbeat.
import { pick, spec, tuned } from './audio/catalog';
import { TRACK_IDS, type Arrangement, type ArrangementSection, type Automation, type DrumVoice, type Groove, type SectionFx, type SongInfo, type Step, type TrackId } from './types';

const PITCH = {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11} as const;
export function nm(name: string) {
  const m = /^([A-G])([#b]?)(-?\d+)$/.exec(name);
  if (!m) throw new Error('Bad note ' + name);
  return 12 * (Number(m[3]) + 1) + PITCH[m[1] as keyof typeof PITCH] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
const notes = (chord: string) => chord.split(' ').map(nm);
const rest = (): Step => ({active: false, note: 60, velocity: .7, probability: 1, gate: .5});
const empty = () => Array.from({length: 16}, rest);
/** [step, note or notes, gate in steps, velocity, probability] */
type Item = [number, number | number[] | string, number?, number?, number?];
export function line(items: Item[]): Step[] {
  const steps = empty();
  for (const [at, n, gate = 1.5, velocity = .8, probability = 1] of items) {
    const list = typeof n === 'string' ? notes(n) : Array.isArray(n) ? n : [n];
    steps[at] = {active: true, note: list[0]!, ...(list.length > 1 ? {notes: list} : {}), velocity, probability, gate};
  }
  return steps;
}
const LEVEL: Record<string, number> = {X: 1, x: .8, o: .55, g: .34};
/** Drum bar: one 16-character string per hit. X accent, x normal, o soft, g ghost, . rest. */
export function hits(pattern: Partial<Record<DrumVoice, string>>, probability: Partial<Record<DrumVoice, number>> = {}): Step[] {
  const steps = empty();
  for (const [hit, text] of Object.entries(pattern) as [DrumVoice, string][]) {
    if (text.length !== 16) throw new Error(`Drum pattern for ${hit} needs 16 steps: "${text}"`);
    [...text].forEach((c, i) => {
      const v = LEVEL[c];
      if (!v) return;
      const s = steps[i]!;
      s.active = true; s.note = 36; s.gate = .3;
      (s.drums ??= []).push(hit); (s.vels ??= []).push(v);
      s.velocity = s.drums.length === 1 ? v : Math.max(s.velocity, v);
      if (probability[hit] !== undefined) s.probability = Math.min(s.probability, probability[hit]!);
    });
  }
  return steps;
}
type Bar = Partial<Record<TrackId, Step[]>>;
interface Mix { volume: number; pan: number; reverb: number; delay: number; duck: number; }
type Hints = Record<string, number>;
interface AutoSpec { track: TrackId; param: string[]; from: number; to: number; }
interface SectionSpec { name: string; bars: number; energy: number; description: string; pages: Bar[]; mix?: Partial<Record<TrackId, Partial<Mix>>>; hints?: Partial<Record<TrackId, Hints>>; automation?: AutoSpec[]; fx?: SectionFx; }
interface SongSpec {
  id: string; name: string; blurb: string; bpm: number; swing: number; key: string; scale: Groove['scale']; seed: number; master: {tape: number; width: number};
  instruments: Record<TrackId, string[]>; base: Record<TrackId, Mix>; hints: Record<TrackId, Hints>; sections: SectionSpec[];
}

function grooveFor(song: SongSpec, section: SectionSpec, bar: Bar, instruments: Record<TrackId, string>): Groove {
  const tracks = {} as Groove['tracks'];
  for (const id of TRACK_IDS) {
    const mix = {...song.base[id], ...section.mix?.[id]};
    tracks[id] = {id, name: id.toUpperCase(), instrument: instruments[id], params: tuned(instruments[id], {...song.hints[id], ...section.hints?.[id]}),
      muted: false, solo: false, volume: mix.volume, pan: mix.pan, reverb: mix.reverb, delay: mix.delay, duck: mix.duck, length: 16, steps: bar[id] ?? empty()};
  }
  return {id: song.id, name: song.name, bpm: song.bpm, swing: song.swing, key: song.key, scale: song.scale, seed: song.seed, tracks, master: song.master};
}
function resolveAutomation(list: AutoSpec[] | undefined, instruments: Record<TrackId, string>): Automation[] {
  const out: Automation[] = [];
  for (const a of list ?? []) {
    const p = spec(instruments[a.track])?.params;
    const id = a.param.map(c => p?.find(q => q.id === c)?.id).find(Boolean);
    if (id) out.push({track: a.track, param: id, from: a.from, to: a.to});
  }
  return out;
}
const names: Record<TrackId, string> = {drums: 'DRUMS', bass: 'BASS', keys: 'KEYS', lead: 'LEAD', pad: 'PAD', perc: 'PERC'};
function instrumentsOf(song: SongSpec) {
  const out = {} as Record<TrackId, string>;
  for (const id of TRACK_IDS) out[id] = pick(id, ...song.instruments[id])?.id ?? song.instruments[id][0]!;
  return out;
}
export function buildSongGroove(song: SongSpec, sectionName: string): Groove {
  const instruments = instrumentsOf(song), s = song.sections.find(x => x.name === sectionName) ?? song.sections[0]!;
  const g = grooveFor(song, s, s.pages[0]!, instruments);
  for (const id of TRACK_IDS) g.tracks[id].name = names[id];
  return g;
}
export function buildSongArrangement(song: SongSpec): Arrangement {
  const instruments = instrumentsOf(song);
  const sections: ArrangementSection[] = song.sections.map(s => {
    const pages = s.pages.map(bar => {
      const g = grooveFor(song, s, bar, instruments);
      for (const id of TRACK_IDS) g.tracks[id].name = names[id];
      return g;
    });
    return {name: s.name, bars: s.bars, energy: s.energy, description: s.description, groove: pages[0]!, pages, automation: resolveAutomation(s.automation, instruments), fx: s.fx};
  });
  return {title: song.name, notes: [song.blurb], source: 'local', sections};
}

// ---------------------------------------------------------------------------------------------- helpers
const cycle = <T,>(items: T[], bars: number) => Array.from({length: bars}, (_, i) => items[i % items.length]!);
const mixBase = (volume: number, pan: number, reverb: number, delay: number, duck: number): Mix => ({volume, pan, reverb, delay, duck});
const ARP = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 2, 1];

// ============================================================================================ 1. Night Drive
const ND_PAD = ['A3 C4 E4 A4', 'F3 A3 C4 F4', 'G3 C4 E4 G4', 'G3 B3 D4 G4'];
const ND_ROOT = [45, 41, 48, 43];
const ndArp = (c: number, vel: number, every = 1) => line(ARP.map((k, s) => [s, notes(ND_PAD[c]!)[k]! + 12, every === 1 ? .9 : 1.8, s % 4 === 0 ? vel : vel * .72] as Item).filter((_, s) => s % every === 0));
const ndBassDrop = (c: number) => line([0, 2, 4, 6, 8, 10, 12, 14].map((s, i) => [s, ND_ROOT[c]! + (i === 6 ? 12 : 0), 1.7, [1, .7, .75, .7, .95, .7, .85, .7][i]!] as Item));
const ndBassVerse = (c: number) => line([[0, ND_ROOT[c]!, 3, 1], [3, ND_ROOT[c]!, 1, .7], [6, ND_ROOT[c]! + 12, 2, .75], [8, ND_ROOT[c]!, 3, .95], [11, ND_ROOT[c]!, 1, .7], [14, ND_ROOT[c]! + 12, 1.5, .75]]);
const ndPad = (c: number, v: number) => line([[0, ND_PAD[c]!, 15.5, v]]);
const HOOK: Item[][] = [
  [[0, 'E5', 3, 1], [4, 'D5', 1.5, .8], [6, 'C5', 2, .85], [8, 'A4', 6, .95]],
  [[0, 'C5', 3, 1], [4, 'A4', 1.5, .8], [6, 'C5', 2, .85], [8, 'F5', 6, .95]],
  [[0, 'E5', 3, 1], [4, 'G5', 2, .85], [6, 'E5', 2, .8], [8, 'D5', 2, .8], [10, 'C5', 5, .9]],
  [[0, 'D5', 3, 1], [4, 'B4', 2, .85], [6, 'D5', 2, .85], [8, 'G5', 7, 1]]
];
const ndHook = (c: number, full = true) => line(full ? HOOK[c]! : [[HOOK[c]![0]![0], HOOK[c]![0]![1], 10, .7]]);
const NIGHT_DRIVE: SongSpec = {
  id: 'night-drive', name: 'Night Drive', blurb: 'Synthwave at 108 BPM in A minor: gated drums, pumping pulse bass, a pluck arpeggio and a gliding lead over wide saw pads.',
  bpm: 108, swing: .06, key: 'A', scale: 'minor', seed: 1984, master: {tape: .15, width: 1.2},
  instruments: {drums: ['kit_808', 'kit_studio', 'kit'], bass: ['bass_pulse', 'bass_sub', 'bass'], keys: ['pluck_synth', 'electric_piano', 'keys'], lead: ['supersaw', 'lead_glide', 'lead'], pad: ['pad_saw', 'pad'], perc: ['kit_house', 'kit_studio', 'kit']},
  base: {drums: mixBase(.9, 0, .1, 0, 0), bass: mixBase(.82, 0, 0, 0, .8), keys: mixBase(.5, .22, .3, .34, .35), lead: mixBase(.58, -.12, .32, .38, .12), pad: mixBase(.46, 0, .4, .1, .85), perc: mixBase(.36, .3, .12, .1, .2)},
  hints: {drums: {tone: .6, decay: .45}, bass: {tone: .45, drive: .35}, keys: {cutoff: .55, release: .2, tone: .6}, lead: {tone: .7, glide: .25, drive: .2, cutoff: .7, detune: .45, spread: .7}, pad: {tone: .55, chorus: .6, width: .8}, perc: {}},
  sections: [
    {name: 'Intro', bars: 8, energy: .3, description: 'Pad opens up under a quiet hat; the pulse bass and kick arrive for the last four bars.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({
        pad: ndPad(c, .55), keys: b >= 2 ? ndArp(c, .4, 2) : undefined,
        bass: b >= 4 ? line([[0, ND_ROOT[c]!, 15, .8]]) : undefined,
        drums: b < 4 ? hits({closed_hat: 'o.o.o.o.o.o.o.o.'}) : hits({kick: 'x.......x.......', closed_hat: 'o.o.o.o.o.o.o.o.', rim: b === 7 ? '....o.......o.o.' : '................'}),
        perc: b >= 2 ? hits({shaker: 'g.g.g.g.g.g.g.g.'}) : undefined
      })),
      mix: {pad: {volume: .5}, drums: {volume: .7}}, hints: {pad: {tone: .2}}, automation: [{track: 'pad', param: ['tone', 'cutoff'], from: .15, to: .7}, {track: 'keys', param: ['cutoff', 'tone'], from: .2, to: .55}], fx: {fill: true}},
    {name: 'Verse', bars: 16, energy: .6, description: 'Half-time pulse bass and a pluck arpeggio; the lead sketches the hook with long notes.',
      pages: [0, 1, 2, 3].map((c): Bar => ({
        drums: hits({kick: 'X.......X.o.....', snare: '....X.......X...', clap: '....x.......x...', closed_hat: 'x.o.x.o.x.o.x.o.', open_hat: '..............o.'}),
        bass: ndBassVerse(c), keys: ndArp(c, .55, 2), lead: ndHook(c, false), pad: ndPad(c, .6), perc: hits({shaker: 'g.g.g.g.g.g.g.g.', conga: '..........o.....'})
      })),
      mix: {keys: {volume: .5}}, automation: [{track: 'keys', param: ['cutoff', 'tone'], from: .4, to: .75}], fx: {riser: 2, fill: true}},
    {name: 'Drop', bars: 16, energy: 1, description: 'Four-on-the-floor kick pumps the pads and arps; pulse bass runs eighths and the full hook answers itself.',
      pages: [0, 1, 2, 3].map((c): Bar => ({
        drums: hits({kick: 'X...X...X...X...', snare: '....X.......X...', clap: '....x.......x...', closed_hat: 'xgxgxgxgxgxgxgxg', open_hat: '..o...o...o...o.'}),
        bass: ndBassDrop(c), keys: ndArp(c, .65), lead: ndHook(c), pad: ndPad(c, .7), perc: hits({shaker: 'xgxgxgxgxgxgxgxg', conga: 'o..o..o.o..o..o.'})
      })),
      mix: {keys: {volume: .58}, lead: {volume: .66}, pad: {volume: .5}, drums: {volume: .95}}, hints: {pad: {tone: .8}, keys: {cutoff: .8}}, fx: {impact: true, crash: true}},
    {name: 'Bridge', bars: 8, energy: .38, description: 'Everything but the pad and a slow arpeggio falls away; reverb opens; a riser pulls into the outro.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({
        pad: ndPad(c, .7), keys: ndArp(c, .45, 4), lead: b >= 4 ? line([[0, HOOK[c]![0]![1] as string, 14, .7]]) : undefined,
        drums: b >= 4 ? hits({kick: 'o.......o.......', rim: '........o.......'}) : hits({ride: 'g...g...g...g...'}),
        bass: b >= 6 ? line([[0, ND_ROOT[c]!, 15, .7]]) : undefined
      })),
      mix: {pad: {volume: .6, reverb: .6}, keys: {reverb: .55, delay: .5}, lead: {reverb: .55}, drums: {volume: .6}}, hints: {pad: {tone: .4}, keys: {cutoff: .35}}, fx: {riser: 1}},
    {name: 'Outro', bars: 8, energy: .3, description: 'Kick and pulse bass hold the groove while the pad and arp thin out to the last chord.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({
        pad: ndPad(c, .6), keys: b < 4 ? ndArp(c, .45, 2) : undefined, bass: b < 6 ? ndBassVerse(c) : undefined,
        drums: b < 6 ? hits({kick: 'X.......X.......', clap: '....x.......x...', closed_hat: 'o.o.o.o.o.o.o.o.'}) : undefined, perc: b < 4 ? hits({shaker: 'g.g.g.g.g.g.g.g.'}) : undefined
      })),
      mix: {drums: {volume: .7}, pad: {volume: .5, reverb: .5}}, automation: [{track: 'pad', param: ['tone', 'cutoff'], from: .65, to: .12}], fx: {crash: true}}
  ]
};

// ============================================================================================ 2. Rooftop (lo-fi)
const LF_KEYS = ['C4 E4 G4 B4', 'C4 E4 F4 A4', 'B3 D4 E4 F4', 'B3 D4 E4 G4'];
const LF_ROOT = [45, 38, 43, 48];
const LF_ORDER = [0, 1, 2, 3];
const lfKeys = (c: number, v: number, sparse = false) => line(sparse ? [[0, LF_KEYS[c]!, 10, v]] : [[0, LF_KEYS[c]!, 5, v], [6, LF_KEYS[c]!, 3, v * .75], [10, LF_KEYS[c]!, 5, v * .85]]);
const lfBass = (c: number, v: number) => line([[0, LF_ROOT[c]!, 5, v], [6, LF_ROOT[c]! + 7, 2, v * .7], [10, LF_ROOT[c]!, 4, v * .9], [14, LF_ROOT[c]! + 12, 1.5, v * .6]]);
const LF_MEL: Item[][] = [
  [[2, 'E5', 4, .7], [8, 'G5', 2, .6], [10, 'E5', 5, .7]],
  [[2, 'F5', 4, .7], [8, 'E5', 2, .6], [10, 'D5', 5, .7]],
  [[0, 'D5', 3, .7], [6, 'F5', 2, .6], [8, 'E5', 7, .7]],
  [[2, 'G5', 3, .7], [6, 'E5', 3, .6], [10, 'D5', 2, .6], [12, 'C5', 4, .7]]
];
const LOFI: SongSpec = {
  id: 'rooftop', name: 'Rooftop', blurb: 'Lo-fi at 78 BPM in A minor: dusty swung drums, an electric piano, soft sub bass and a felt-piano melody under tape wobble.',
  bpm: 78, swing: .4, key: 'A', scale: 'minor', seed: 2077, master: {tape: .55, width: 1},
  instruments: {drums: ['kit_lofi', 'kit_studio'], bass: ['bass_sub', 'bass'], keys: ['electric_piano', 'tine_piano', 'keys'], lead: ['felt_piano', 'fm_bell', 'lead'], pad: ['pad_warm', 'pad'], perc: ['kit_studio', 'kit_house', 'kit']},
  base: {drums: mixBase(.82, 0, .16, 0, 0), bass: mixBase(.78, 0, 0, 0, .35), keys: mixBase(.58, -.15, .3, .16, .12), lead: mixBase(.5, .2, .4, .3, 0), pad: mixBase(.4, 0, .5, 0, .3), perc: mixBase(.3, .25, .15, 0, 0)},
  hints: {drums: {tone: .35, decay: .5, crackle: .7, drive: .2}, bass: {tone: .35, drive: .2}, keys: {tone: .45, chorus: .5, stereo: .6, drive: .12}, lead: {tone: .5}, pad: {cutoff: .22, chorus: .5}, perc: {tone: .4}},
  sections: [
    {name: 'Intro', bars: 8, energy: .25, description: 'Dusty piano alone, then the hat creeps in; the pad is a faint wash behind it.',
      pages: LF_ORDER.concat(LF_ORDER).map((c, b): Bar => ({keys: lfKeys(c, .62, b < 2), pad: b >= 4 ? line([[0, LF_KEYS[c]!.split(' ').map(n => nm(n) - 12), 15, .5]]) : undefined, drums: b >= 4 ? hits({closed_hat: 'o.g.o.g.o.g.o.g.'}) : undefined, perc: b >= 6 ? hits({shaker: 'g...g...g...g...'}) : undefined})),
      hints: {keys: {tone: .3}}, fx: {}},
    {name: 'Verse', bars: 16, energy: .55, description: 'Swung kick and snare settle in with the soft sub bass; the piano comps off the beat.',
      pages: LF_ORDER.map((c): Bar => ({drums: hits({kick: 'X......x..x.....', snare: '....X.......X...', closed_hat: 'x.g.x.g.x.g.x.gg', open_hat: '..............o.'}), bass: lfBass(c, .85), keys: lfKeys(c, .7), perc: hits({shaker: 'g.g.g.g.g.g.g.g.'}), pad: line([[0, LF_KEYS[c]!.split(' ').map(n => nm(n) - 12), 15, .5]])})),
      fx: {riser: 1, fill: true}},
    {name: 'Drop', bars: 16, energy: .85, description: 'The melody steps out on felt piano and the pad blooms; the kit adds rim clicks and a second snare ghost.',
      pages: LF_ORDER.map((c): Bar => ({drums: hits({kick: 'X......x..x...g.', snare: '....X..g....X..g', closed_hat: 'xgxgxgxgxgxgxgxg', rim: '..o...........o.', open_hat: '..o...o...o...o.'}), bass: lfBass(c, .95), keys: lfKeys(c, .75), lead: line(LF_MEL[c]!), pad: line([[0, LF_KEYS[c]!.split(' ').map(n => nm(n) - 12), 15, .65]]), perc: hits({shaker: 'xgxgxgxgxgxgxgxg', rim: '....o.......o...'})})),
      mix: {lead: {volume: .58}, pad: {volume: .46}}, fx: {impact: true, crash: true}},
    {name: 'Bridge', bars: 8, energy: .3, description: 'Drums and bass drop out; the piano and pad hang in tape and reverb with a single bell-like melody line.',
      pages: LF_ORDER.concat(LF_ORDER).map((c, b): Bar => ({keys: lfKeys(c, .6, true), pad: line([[0, LF_KEYS[c]!.split(' ').map(n => nm(n) - 12), 15, .7]]), lead: b % 2 ? line([[4, LF_MEL[c]![0]![1] as string, 10, .55]]) : undefined, drums: b >= 6 ? hits({rim: '....o.......o...'}) : undefined})),
      mix: {keys: {reverb: .55, volume: .5}, pad: {volume: .55, reverb: .65}, lead: {reverb: .6}}, hints: {keys: {tone: .28}}, fx: {riser: 1}},
    {name: 'Outro', bars: 8, energy: .22, description: 'The beat returns light, then thins until only the piano rings out.',
      pages: LF_ORDER.concat(LF_ORDER).map((c, b): Bar => ({keys: lfKeys(c, .62, b > 4), bass: b < 4 ? lfBass(c, .7) : undefined, drums: b < 5 ? hits({kick: 'X...............', snare: '....o.......o...', closed_hat: 'o.g.o.g.o.g.o.g.'}) : undefined, pad: b < 6 ? line([[0, LF_KEYS[c]!.split(' ').map(n => nm(n) - 12), 15, .5]]) : undefined})),
      mix: {drums: {volume: .65}}, fx: {crash: true}}
  ]
};

// ============================================================================================ 3. Acid house
const AC_ROOT = [33, 33, 29, 31];
const AC_CHORD = ['A3 C4 E4 G4', 'A3 C4 E4 G4', 'A3 C4 F4 A4', 'B3 D4 F4 G4'];
function acid(c: number, variant: number): Step[] {
  const r = AC_ROOT[c]! + 12, o = r + 12;
  const a: Item[] = variant === 0
    ? [[0, r, 1.2, 1], [2, r, .9, .6], [3, o, .9, .9], [5, r, .9, .6], [7, r + 3, 1.5, .95], [8, r, .9, .7], [10, r, .9, .6], [11, o, .9, .9], [13, r + 7, 1.5, .85], [15, r, .9, .7]]
    : [[0, r, 1.2, 1], [2, r, .9, .6], [4, r + 3, .9, .75], [6, r, 1.8, .95], [8, r + 10, .9, .8], [10, r, .9, .6], [11, o, .9, .9], [12, r + 7, .9, .7], [14, r + 3, 1.5, .9]];
  return line(a);
}
const acStab = (c: number, v: number) => line([[3, AC_CHORD[c]!, 1.4, v], [6, AC_CHORD[c]!, 1.2, v * .85], [11, AC_CHORD[c]!, 1.4, v * .9], [14, AC_CHORD[c]!, 1, v * .7]]);
const AC_LEAD: Item[][] = [
  [[0, 'A5', 1.5, .8], [3, 'C6', 1.5, .8], [6, 'A5', 1.5, .8], [8, 'G5', 2, .8], [12, 'E5', 3, .85]],
  [[0, 'A5', 1.5, .8], [3, 'C6', 1.5, .8], [6, 'D6', 1.5, .8], [8, 'C6', 2, .8], [12, 'A5', 3, .85]],
  [[0, 'F5', 1.5, .8], [3, 'A5', 1.5, .8], [6, 'C6', 1.5, .8], [8, 'A5', 2, .8], [12, 'F5', 3, .85]],
  [[0, 'G5', 1.5, .8], [3, 'B5', 1.5, .8], [6, 'D6', 1.5, .8], [8, 'B5', 2, .8], [12, 'G5', 3, .85]]
];
const HOUSE_KICK = 'X...X...X...X...';
const ACID: SongSpec = {
  id: 'acid-house', name: 'Acid Floor', blurb: 'Acid house at 124 BPM in A minor: four-on-the-floor kick, a resonant bass line whose filter opens through the drop, off-beat stabs and a hook.',
  bpm: 124, swing: .05, key: 'A', scale: 'minor', seed: 303, master: {tape: .1, width: 1.1},
  instruments: {drums: ['kit_house', 'kit_808'], bass: ['acid', 'bass_pulse', 'bass'], keys: ['electric_piano', 'organ', 'keys'], lead: ['lead_glide', 'lead'], pad: ['pad_saw', 'pad'], perc: ['kit_808', 'kit_studio', 'kit']},
  base: {drums: mixBase(.9, 0, .06, 0, 0), bass: mixBase(.84, 0, .02, .08, .75), keys: mixBase(.46, .2, .25, .4, .45), lead: mixBase(.5, -.1, .3, .4, .2), pad: mixBase(.36, 0, .45, 0, .85), perc: mixBase(.34, -.25, .1, .08, .2)},
  hints: {drums: {tone: .55, decay: .4}, bass: {cutoff: .3, reso: .75, envmod: .6, accent: .7, slide: .5, drive: .5}, keys: {tone: .55, bright: .7, release: .12, chorus: .3, drive: .2, leslie: .4}, lead: {tone: .75, glide: .1, drive: .35}, pad: {tone: .35}, perc: {tone: .6}},
  sections: [
    {name: 'Intro', bars: 8, energy: .35, description: 'Kick and hats alone, then the acid line creeps in behind a closed filter.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({drums: hits({kick: b < 2 ? 'X.......X.......' : HOUSE_KICK, closed_hat: b < 2 ? '................' : '..o...o...o...o.', clap: b >= 6 ? '....o.......o...' : '................'}), bass: b >= 4 ? acid(c, 0) : undefined, perc: b >= 2 ? hits({shaker: 'g.g.g.g.g.g.g.g.'}) : undefined})),
      hints: {bass: {cutoff: .1}}, automation: [{track: 'bass', param: ['cutoff', 'tone'], from: .08, to: .45}], fx: {fill: true}},
    {name: 'Verse', bars: 16, energy: .62, description: 'The acid line plays its full pattern while the filter slowly opens; stabs answer on the off-beats.',
      pages: [0, 1, 2, 3].map((c, b): Bar => ({drums: hits({kick: HOUSE_KICK, clap: '....x.......x...', closed_hat: 'g.g.g.g.g.g.g.g.', open_hat: '..x...x...x...x.'}), bass: acid(c, b % 2), keys: b >= 2 ? acStab(c, .6) : undefined, perc: hits({shaker: 'xgxgxgxgxgxgxgxg'})})),
      automation: [{track: 'bass', param: ['cutoff', 'tone'], from: .3, to: .6}], fx: {riser: 2, fill: true}},
    {name: 'Drop', bars: 16, energy: 1, description: 'Full kit, stabs and the hook on top; the bass filter sweeps wide open and the pad ducks hard under every kick.',
      pages: [0, 1, 2, 3].map((c, b): Bar => ({drums: hits({kick: HOUSE_KICK, clap: '....X.......X...', closed_hat: 'xgxgxgxgxgxgxgxg', open_hat: '..X...X...X...X.', ride: '..............o.'}), bass: acid(c, b % 2), keys: acStab(c, .72), lead: line(AC_LEAD[c]!), pad: line([[0, AC_CHORD[c]!, 15.5, .6]]), perc: hits({shaker: 'xgxgxgxgxgxgxgxg', conga: 'o..o..o...o..o..'})})),
      mix: {lead: {volume: .56}, drums: {volume: .95}}, hints: {pad: {tone: .55}}, automation: [{track: 'bass', param: ['cutoff', 'tone'], from: .35, to: .95}], fx: {impact: true, crash: true}},
    {name: 'Bridge', bars: 8, energy: .35, description: 'The kick drops out; the acid line fades into pad and delay while claps build to the last bar.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({pad: line([[0, AC_CHORD[c]!, 15.5, .7]]), bass: b < 6 ? acid(c, 1) : undefined, keys: b >= 2 ? line([[3, AC_CHORD[c]!, 1.4, .6], [11, AC_CHORD[c]!, 1.4, .5]]) : undefined, drums: b >= 4 ? hits({clap: b >= 6 ? 'x.x.x.x.x.x.x.x.' : '....o.......o...', closed_hat: 'g.g.g.g.g.g.g.g.'}) : hits({ride: 'g...g...g...g...'})})),
      mix: {pad: {volume: .5, reverb: .65}, keys: {delay: .6, reverb: .5}, bass: {volume: .74}}, hints: {pad: {tone: .45}}, automation: [{track: 'bass', param: ['cutoff', 'tone'], from: .75, to: .2}], fx: {riser: 2}},
    {name: 'Outro', bars: 8, energy: .35, description: 'Kick and hats carry the groove out while the acid line closes its filter.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({drums: hits({kick: HOUSE_KICK, closed_hat: b < 6 ? '..o...o...o...o.' : '................', clap: b < 4 ? '....x.......x...' : '................'}), bass: b < 4 ? acid(c, 0) : undefined, perc: b < 6 ? hits({shaker: 'g.g.g.g.g.g.g.g.'}) : undefined})),
      mix: {drums: {volume: .8}}, automation: [{track: 'bass', param: ['cutoff', 'tone'], from: .5, to: .08}], fx: {crash: true}}
  ]
};

// ============================================================================================ 4. Kanda Rain
const KR_CHORD = ['D3 F3 A3 C4 E4', 'Bb2 D3 F3 A3', 'G2 Bb2 D3 F3 A3', 'A2 D3 E3 G3'];
const KR_ROOT = [38, 34, 31, 33];
// Hirajoshi on D: D E F A Bb. The koto arpeggios stay inside it.
const KOTO: Item[][] = [
  [[0, 'D4', 2, .8], [2, 'A4', 2, .7], [4, 'F4', 2, .7], [6, 'A4', 2, .65], [8, 'D5', 3, .8], [11, 'A4', 2, .6], [13, 'F4', 3, .65]],
  [[0, 'Bb3', 2, .8], [2, 'F4', 2, .7], [4, 'D4', 2, .7], [6, 'F4', 2, .65], [8, 'Bb4', 3, .8], [11, 'F4', 2, .6], [13, 'D4', 3, .65]],
  [[0, 'G3', 2, .8], [2, 'D4', 2, .7], [4, 'Bb3', 2, .7], [6, 'D4', 2, .65], [8, 'A4', 3, .8], [11, 'F4', 2, .6], [13, 'D4', 3, .65]],
  [[0, 'A3', 2, .8], [2, 'E4', 2, .7], [4, 'A4', 2, .7], [6, 'E4', 2, .65], [8, 'D5', 3, .8], [11, 'A4', 2, .6], [13, 'E4', 3, .65]]
];
const BREATH: Item[][] = [
  [[0, 'A4', 6, .7], [8, 'D5', 7, .75]], [[0, 'Bb4', 6, .7], [8, 'F5', 7, .75]], [[0, 'D5', 7, .7], [8, 'Bb4', 7, .7]], [[0, 'E5', 6, .7], [8, 'A4', 7, .8]]
];
const krChord = (c: number, v: number, sparse = false) => line(sparse ? [[0, KR_CHORD[c]!, 14, v]] : [[0, KR_CHORD[c]!, 8, v], [10, KR_CHORD[c]!, 4, v * .6]]);
const krSub = (c: number, v: number) => line([[0, KR_ROOT[c]!, 6, v], [8, KR_ROOT[c]!, 4, v * .8], [12, KR_ROOT[c]! + 7, 3, v * .6]]);
const RAIN = {closed_hat: 'g.gg.g.gg.g.gg.g'};
const KANDA: SongSpec = {
  id: 'kanda-rain', name: 'Kanda Rain', blurb: 'The city after it moved to night: 84 BPM in D minor, koto and tine piano over a soft rain-pattern beat, a breathy lead, warm pads and a long hall.',
  bpm: 84, swing: .18, key: 'D', scale: 'minor', seed: 1103, master: {tape: .35, width: 1.2},
  instruments: {drums: ['kit_lofi', 'kit_studio'], bass: ['bass_sub', 'bass'], keys: ['koto', 'pluck_synth', 'tine_piano'], lead: ['vocal_chop', 'bowed_solo', 'lead'], pad: ['pad_warm', 'pad'], perc: ['kit_studio', 'kit_lofi', 'kit']},
  base: {drums: mixBase(.74, 0, .3, 0, 0), bass: mixBase(.7, 0, .05, 0, .3), keys: mixBase(.62, -.2, .45, .26, 0), lead: mixBase(.56, .18, .55, .36, 0), pad: mixBase(.42, 0, .6, 0, .25), perc: mixBase(.3, .3, .3, .1, 0)},
  hints: {drums: {tone: .3, decay: .4, crackle: .3, drive: .1}, bass: {tone: .3, drive: .1}, keys: {tone: .6, chorus: .3, stereo: .7, cutoff: .6}, lead: {breath: .8, chop: 0, choir: .25, vibrato: .35, vowel: .3, tone: .6, bow: .4}, pad: {cutoff: .3, chorus: .5, attack: .6}, perc: {tone: .4}},
  sections: [
    {name: 'Intro', bars: 8, energy: .22, description: 'Rain on glass: only a few ghost hats and the first koto phrases through a long hall.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({keys: b >= 1 ? line(KOTO[c]!.filter((_, i) => i % 2 === 0)) : line([[0, KOTO[c]![0]![1] as string, 6, .6]]), pad: line([[0, KR_CHORD[c]!, 15.5, .5]]), drums: hits(RAIN, {closed_hat: .55}), perc: b >= 4 ? hits({shaker: 'g...g...g...g...'}, {shaker: .7}) : undefined})),
      mix: {drums: {volume: .5}}, hints: {pad: {cutoff: .18}}, automation: [{track: 'pad', param: ['cutoff', 'tone'], from: .1, to: .45}], fx: {}},
    {name: 'Verse', bars: 16, energy: .5, description: 'A soft rim-and-kick beat settles in; the sub bass breathes under tine chords and the koto line.',
      pages: [0, 1, 2, 3].map((c): Bar => ({drums: hits({kick: 'X.......x.g.....', rim: '....x.......x...', ...RAIN, shaker: '..g...g...g...g.'}, {closed_hat: .6}), bass: krSub(c, .8), keys: line(KOTO[c]!), lead: undefined, pad: line([[0, KR_CHORD[c]!, 15.5, .55]]), perc: hits({shaker: 'g.g.g.g.g.g.g.g.'}, {shaker: .75})})),
      mix: {keys: {volume: .6}}, fx: {riser: 1, fill: false}},
    {name: 'Drop', bars: 16, energy: .8, description: 'The breathy lead enters over the koto and tine chords; the beat lifts to a full pocket, with the rain-hats open.',
      pages: [0, 1, 2, 3].map((c): Bar => ({drums: hits({kick: 'X......x.xg.....', snare: '....o.......o..g', rim: '....x.......x...', closed_hat: 'xgxgxgxgxgxgxgxg', open_hat: '..............o.'}), bass: krSub(c, .9), keys: line(KOTO[c]!), lead: line(BREATH[c]!), pad: line([[0, KR_CHORD[c]!, 15.5, .65]]), perc: hits({shaker: 'xgxgxgxgxgxgxgxg', conga: '......o.......o.'})})),
      mix: {lead: {volume: .66}, pad: {volume: .5}, drums: {volume: .8}}, fx: {impact: true, crash: true}},
    {name: 'Bridge', bars: 8, energy: .26, description: 'Beat and bass fall away; tine chords, pad and the breathy lead hang in the hall like a lit window.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({keys: krChord(c, .6, true), pad: line([[0, KR_CHORD[c]!, 15.5, .7]]), lead: line(BREATH[c]!.map(([s, n, g, v]) => [s, n, g, (v ?? .7) * .85] as Item)), drums: b >= 6 ? hits(RAIN, {closed_hat: .5}) : undefined})),
      mix: {keys: {reverb: .6, volume: .52}, lead: {volume: .52, reverb: .65}, pad: {volume: .55, reverb: .7}}, fx: {riser: 1}},
    {name: 'Outro', bars: 8, energy: .2, description: 'The koto returns alone with the rain; each bar loses a layer until the last chord rings.',
      pages: [0, 1, 2, 3, 0, 1, 2, 3].map((c, b): Bar => ({keys: b < 6 ? line(KOTO[c]!) : line([[0, KOTO[c]![0]![1] as string, 12, .55]]), pad: b < 7 ? line([[0, KR_CHORD[c]!, 15.5, .5]]) : undefined, bass: b < 3 ? krSub(c, .6) : undefined, drums: b < 5 ? hits(RAIN, {closed_hat: .6}) : undefined, perc: b < 2 ? hits({shaker: 'g...g...g...g...'}) : undefined})),
      mix: {drums: {volume: .5}}, fx: {crash: false}}
  ]
};

export const SONGS: SongSpec[] = [NIGHT_DRIVE, LOFI, ACID, KANDA];
export const songInfos = (): SongInfo[] => SONGS.map(s => ({id: s.id, name: s.name, blurb: s.blurb}));
export function loadSong(id: string) {
  const song = SONGS.find(s => s.id === id) ?? SONGS[0]!;
  const arrangement = buildSongArrangement(song);
  const groove = structuredClone(arrangement.sections.find(s => s.name === 'Drop')?.groove ?? arrangement.sections[0]!.groove);
  groove.name = song.name;
  return {song, arrangement, groove};
}
