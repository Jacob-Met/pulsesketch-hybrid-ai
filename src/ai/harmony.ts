import type { Groove } from '../types';

const scales = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10]
};
const natural: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const mod = (n: number, m: number) => ((n % m) + m) % m;

function tonic(key: string) {
  const match = /^([A-G])([#♯b♭]?)/i.exec(key);
  if (!match) return 5;
  const accidental = /[#♯]/.test(match[2]) ? 1 : /[b♭]/.test(match[2]) ? -1 : 0;
  return mod(natural[match[1].toUpperCase()] + accidental, 12);
}
export function pitch(g: Groove, degree: number, octave: number) {
  const note = 12 * (octave + Math.floor(degree / 7)) + tonic(g.key) + scales[g.scale][mod(degree, 7)];
  return Math.min(127, Math.max(0, note));
}

// Remap each original scale degree into the destination mode in the nearest
// register. Chromatic notes retain their accidental relative to the degree.
export function retune(g: Groove, direction: string) {
  const prompt = direction.replace(/♭/g, 'b').replace(/♯/g, '#');
  const named = /\b([a-g][#b]?)\s+(major|minor|dorian)\b/i.exec(prompt);
  const keyOnly = /\b(?:transpose(?:\s+to)?|key\s+of|modulate\s+to|in)\s+([a-g][#b]?)(?=\s|$|[,.])/i.exec(prompt);
  const modeOnly = /\b(major|minor|dorian)\s+(?:mode|scale)\b/i.exec(prompt);
  const isArticle = named?.[1] === 'a' && /^(?:a minor|a major)\s+(?:chord|triad|seventh|ninth|7th|9th)/i.test(prompt.slice(named.index));
  const keyText = (isArticle ? undefined : named?.[1]) ?? keyOnly?.[1];
  const modeText = (isArticle ? undefined : named?.[2]) ?? modeOnly?.[1];
  if (!keyText && !modeText) return;
  const key = keyText ? keyText[0].toUpperCase() + keyText.slice(1) : g.key;
  const mode = (modeText?.toLowerCase() ?? g.scale) as Groove['scale'];
  const source = scales[g.scale], target = scales[mode];
  const sourceTonic = tonic(g.key), transpose = mod(tonic(key) - sourceTonic + 6, 12) - 6;
  function remap(note: number) {
    const pc = mod(note - sourceTonic, 12);
    let degree = 0;
    while (degree + 1 < source.length && source[degree + 1] <= pc) degree++;
    let result = note + transpose + target[degree] - source[degree];
    // At a MIDI boundary use the same pitch class in the adjacent octave.
    if (result < 0) result += 12;
    if (result > 127) result -= 12;
    return result;
  }
  for (const id of ['bass', 'keys', 'lead', 'pad'] as const) {
    for (const step of g.tracks[id].steps) {
      step.note = remap(step.note);
      if (step.notes) step.notes = step.notes.map(remap);
    }
  }
  g.key = key;
  g.scale = mode;
}
export interface ChordShape { intervals: number[]; chromatic: boolean }
export function chordShape(prompt: string): ChordShape | undefined {
  const ninth = /\b(?:9ths?|ninths?|jazz)\b/i.test(prompt) || /(?:maj|min|m)9\b/i.test(prompt);
  const seventh = /\b(?:7ths?|sevenths?|dominant)\b/i.test(prompt) || /(?:maj|min|m)7\b/i.test(prompt);
  if (/\bpower\s+(?:chord|fifth)/i.test(prompt)) return {intervals:[0,7], chromatic:true};
  if (/\bsus(?:pended)?\s*4?\b/i.test(prompt)) return {intervals:[0,5,7], chromatic:true};
  if (/\bdominant\b/i.test(prompt)) return {intervals:ninth ? [0,4,7,10,14] : [0,4,7,10], chromatic:true};
  const quality = /\b(major|minor)\s+(?:triad|chord|seventh|ninth|7th|9th)/i.exec(prompt);
  const symbol = /(?:maj|min|m)[79]\b/i.exec(prompt)?.[0].toLowerCase();
  if (quality || symbol) {
    const minor = quality ? quality[1].toLowerCase() === 'minor' : !symbol?.startsWith('maj');
    const intervals = [0, minor ? 3 : 4, 7];
    if (seventh || ninth) intervals.push(minor ? 10 : 11);
    if (ninth) intervals.push(14);
    return {intervals, chromatic:true};
  }
  if (!ninth && !seventh && !/\btriads?\b/i.test(prompt)) return;
  return {intervals:ninth ? [0,2,4,6,8] : seventh ? [0,2,4,6] : [0,2,4], chromatic:false};
}

// Compare inversions and octave placements by the total distance travelled by
// the ordered voices. The first chord anchors the phrase in the pad register.
export function voiceChord(g: Groove, degree: number, shape: ChordShape, previous: number[]) {
  const base = shape.intervals.map(interval => shape.chromatic ? pitch(g, degree, 4) + interval : pitch(g, degree + interval, 4));
  if (!previous.length) return base;
  const classes = base.map(note => note % 12).sort((a,b) => a-b);
  let best = base, bestDistance = Infinity;
  for (let inversion = 0; inversion < classes.length; inversion++) {
    const ascending = classes.slice(inversion).concat(classes.slice(0,inversion).map(n => n+12));
    for (let octave = 3; octave <= 6; octave++) {
      const chord = ascending.map(n => 12 * octave + n);
      if (chord[0] < 43 || chord[chord.length-1] > 88) continue;
      const distance = chord.reduce((sum, n, i) => sum + Math.abs(n - previous[i]), 0);
      if (distance < bestDistance) { bestDistance = distance; best = chord; }
    }
  }
  return best;
}

export function prepareArrangement(g: Groove, prompt: string) {
  if (!prompt.trim()) return g;
  const section = structuredClone(g);
  retune(section, prompt);
  const shape = chordShape(prompt);
  if (!shape) return section;
  for (const id of ['keys', 'pad'] as const) {
    let previous: number[] = [];
    for (const step of section.tracks[id].steps) {
      if (!step.active) continue;
      const pc = mod(step.note - tonic(section.key), 12);
      const degree = scales[section.scale].reduce((best, candidate, i, scale) =>
        Math.abs(candidate - pc) < Math.abs(scale[best] - pc) ? i : best, 0);
      previous = voiceChord(section, degree, shape, previous);
      step.notes = [...previous];
      step.note = previous[0];
    }
  }
  return section;
}
