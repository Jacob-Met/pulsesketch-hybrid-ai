// Stand-in for the Hamon WASM package, used until vendor/hamon-audio exists. Same API, simple synthesis.
import type { InstrumentSpec, ParamSpec } from './catalog';

const P = (id: string, name: string, min: number, max: number, def: number, unit = ''): ParamSpec => ({id, name, min, max, default: def, unit});
export const STANDIN_CATALOG: InstrumentSpec[] = [
  {id: 'sub_bass', name: 'Sub bass', kind: 'Pitched', role: 'bass', params: [P('cutoff', 'Cutoff', 80, 6000, 900, 'Hz'), P('drive', 'Drive', 0, 1, .2), P('decay', 'Decay', .05, 1.5, .4, 's')]},
  {id: 'acid_bass', name: 'Acid bass', kind: 'Pitched', role: 'bass', params: [P('cutoff', 'Cutoff', 80, 8000, 700, 'Hz'), P('resonance', 'Resonance', 0, 1, .6), P('decay', 'Decay', .05, 1, .25, 's'), P('drive', 'Drive', 0, 1, .4)]},
  {id: 'tine_piano', name: 'Tine piano', kind: 'Pitched', role: 'keys', params: [P('brightness', 'Brightness', 0, 1, .5), P('decay', 'Decay', .2, 3, 1.2, 's')]},
  {id: 'felt_piano', name: 'Felt piano', kind: 'Pitched', role: 'keys', params: [P('brightness', 'Brightness', 0, 1, .35), P('decay', 'Decay', .2, 3, 1.6, 's')]},
  {id: 'pluck', name: 'Pluck', kind: 'Pitched', role: 'pluck', params: [P('cutoff', 'Cutoff', 200, 9000, 3000, 'Hz'), P('decay', 'Decay', .05, 1.5, .35, 's')]},
  {id: 'glide_lead', name: 'Glide lead', kind: 'Pitched', role: 'lead', params: [P('cutoff', 'Cutoff', 300, 9000, 3200, 'Hz'), P('vibrato', 'Vibrato', 0, 1, .3), P('release', 'Release', .05, 2, .4, 's')]},
  {id: 'warm_pad', name: 'Warm pad', kind: 'Pitched', role: 'pad', params: [P('cutoff', 'Cutoff', 200, 8000, 1800, 'Hz'), P('attack', 'Attack', .02, 2, .5, 's'), P('release', 'Release', .1, 3, 1.2, 's')]},
  {id: 'riser', name: 'Riser', kind: 'Pitched', role: 'fx', params: [P('brightness', 'Brightness', 0, 1, .6)]},
  {id: 'impact', name: 'Impact', kind: 'Pitched', role: 'fx', params: [P('size', 'Size', 0, 1, .6)]},
  {id: 'kit_808', name: '808 kit', kind: 'Drums', role: 'drums', params: [P('tune', 'Tune', 0, 1, .5), P('decay', 'Decay', 0, 1, .5)]},
  {id: 'kit_perc', name: 'Hand perc kit', kind: 'Drums', role: 'perc', params: [P('tune', 'Tune', 0, 1, .5)]}
];
const TAU = Math.PI * 2;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s, 1664525) + 1013904223 >>> 0) / 4294967296) * 2 - 1; }
function lp(buf: Float32Array, cutoff: number, rate: number) {
  const a = 1 - Math.exp(-TAU * Math.min(cutoff, rate * .45) / rate); let y = 0;
  for (let i = 0; i < buf.length; i++) buf[i] = y += a * (buf[i]! - y);
}
function stereo(mono: Float32Array, spread = 0) {
  const out = new Float32Array(mono.length * 2), d = Math.round(spread * 40);
  for (let i = 0; i < mono.length; i++) { out[2 * i] = mono[i]!; out[2 * i + 1] = mono[Math.max(0, i - d)]!; }
  return out;
}
const parse = (json: string): Record<string, number> => { try { return JSON.parse(json || '{}'); } catch { return {}; } };
const num = (p: Record<string, number>, k: string, d: number) => typeof p[k] === 'number' ? p[k]! : d;

export function catalog() { return JSON.stringify(STANDIN_CATALOG); }
export function render_note(id: string, paramsJson: string, midi: number, dur: number, vel: number, seed: number, rate: number) {
  if (!STANDIN_CATALOG.some(i => i.id === id && i.kind === 'Pitched')) return new Float32Array(0);
  const p = parse(paramsJson), f = hz(midi), rnd = rng(seed);
  const tail = id === 'warm_pad' ? num(p, 'release', 1.2) : id.includes('piano') ? num(p, 'decay', 1.2) : .25;
  const n = Math.max(64, Math.round((dur + tail) * rate)), x = new Float32Array(n);
  let ph = 0, ph2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, gate = t < dur ? 1 : Math.exp(-(t - dur) * 12);
    let s = 0;
    if (id === 'sub_bass' || id === 'acid_bass') { ph += f / rate; s = id === 'acid_bass' ? (ph % 1) * 2 - 1 : Math.sin(TAU * ph) + .3 * Math.sin(TAU * ph * 2); s *= Math.exp(-t / (num(p, 'decay', .4) * 2)) * gate; }
    else if (id.includes('piano')) { ph += f / rate; s = (Math.sin(TAU * ph) + num(p, 'brightness', .5) * .5 * Math.sin(TAU * ph * 3)) * Math.exp(-t * 3 / num(p, 'decay', 1.2)) * Math.min(1, t * 400); }
    else if (id === 'warm_pad') { ph += f / rate; ph2 += f * 1.006 / rate; s = ((ph % 1) + (ph2 % 1) - 1) * Math.min(1, t / num(p, 'attack', .5)) * gate; }
    else if (id === 'riser') { const u = t / Math.max(.1, dur); ph += (200 + 3000 * u * u) / rate; s = (rnd() * .5 + Math.sin(TAU * ph) * .5) * u * u; }
    else if (id === 'impact') { ph += (60 * Math.exp(-t * 3)) / rate; s = Math.sin(TAU * ph) * Math.exp(-t * 1.5) + rnd() * .2 * Math.exp(-t * 6); }
    else { ph += f / rate; s = ((ph % 1) * 2 - 1) * Math.exp(-t * 3) * gate; }
    x[i] = s * vel * .5;
  }
  if (id === 'acid_bass' || id === 'sub_bass') lp(x, num(p, 'cutoff', 900), rate);
  else if (id !== 'impact') lp(x, num(p, 'cutoff', 4000), rate);
  return stereo(x, id === 'warm_pad' ? 1 : 0);
}
export function render_hit(id: string, paramsJson: string, hit: string, vel: number, seed: number, rate: number) {
  if (!STANDIN_CATALOG.some(i => i.id === id && i.kind === 'Drums')) return new Float32Array(0);
  const p = parse(paramsJson), rnd = rng(seed), tune = .6 + num(p, 'tune', .5) * .8;
  const len = hit === 'crash' || hit === 'open_hat' || hit === 'ride' ? .8 : hit === 'kick' ? .45 : hit.includes('hat') || hit === 'shaker' || hit === 'rim' ? .12 : .3;
  const n = Math.round(len * rate), x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate; let s = 0;
    if (hit === 'kick') { ph += (50 + 120 * Math.exp(-t * 30)) * tune / rate; s = Math.sin(TAU * ph) * Math.exp(-t * 7); }
    else if (hit === 'snare' || hit === 'clap') s = (rnd() * .8 + Math.sin(TAU * 190 * tune * t) * .4) * Math.exp(-t * 14);
    else if (hit.startsWith('tom') || hit === 'conga') { ph += (hit === 'tom_low' ? 110 : 190) * tune / rate; s = Math.sin(TAU * ph) * Math.exp(-t * 9); }
    else s = rnd() * Math.exp(-t * (hit === 'closed_hat' || hit === 'shaker' || hit === 'rim' ? 70 : 10));
    x[i] = s * vel * .7;
  }
  if (hit.includes('hat') || hit === 'crash' || hit === 'shaker' || hit === 'ride') { let y = 0; for (let i = 0; i < n; i++) { const v = x[i]!; x[i] = v - y; y += .3 * (v - y); } }
  return stereo(x);
}
export function hall_ir(rate: number, seconds: number, seed: number) {
  const n = Math.round(rate * seconds), out = new Float32Array(n * 2), rnd = rng(seed);
  for (let i = 0; i < n; i++) { const e = Math.exp(-3.2 * i / n) * (i < 800 ? i / 800 : 1); out[2 * i] = rnd() * e * .25; out[2 * i + 1] = rnd() * e * .25; }
  return out;
}
interface SongTrack { id: string; instrument: string; params?: Record<string, number>; gain_db?: number; pan?: number; }
interface SongEvent { track: string; t: number; midi?: number; dur?: number; vel: number; hit?: string; }
function mix(songJson: string) {
  const s = JSON.parse(songJson) as {rate?: number; seed?: number; tracks: SongTrack[]; events: SongEvent[]};
  const rate = s.rate ?? 48000, byId = new Map(s.tracks.map(t => [t.id, t]));
  let end = 0; const bufs: [number, Float32Array][] = [];
  for (const e of s.events) {
    const tr = byId.get(e.track); if (!tr) continue;
    const params = JSON.stringify(tr.params ?? {}), gain = 10 ** ((tr.gain_db ?? 0) / 20);
    const b = e.hit ? render_hit(tr.instrument, params, e.hit, e.vel, 1, rate) : render_note(tr.instrument, params, e.midi ?? 60, e.dur ?? .3, e.vel, 1, rate);
    for (let i = 0; i < b.length; i++) b[i]! *= gain;
    const at = Math.round(e.t * rate); bufs.push([at, b]); end = Math.max(end, at + b.length / 2);
  }
  const out = new Float32Array(end * 2 + 2);
  for (const [at, b] of bufs) for (let i = 0; i < b.length; i++) out[at * 2 + i]! += b[i]!;
  return {rate, out};
}
function loudness(out: Float32Array) {
  let sum = 0, peak = 0;
  for (let i = 0; i < out.length; i++) { sum += out[i]! * out[i]!; peak = Math.max(peak, Math.abs(out[i]!)); }
  return {peak, rms: Math.sqrt(sum / Math.max(1, out.length))};
}
export function song_report(songJson: string) {
  const {rate, out} = mix(songJson), {peak, rms} = loudness(out);
  return JSON.stringify({lufs: 20 * Math.log10(Math.max(1e-6, rms)) - .7, true_peak_db: 20 * Math.log10(Math.max(1e-6, peak)), lra: 0, seconds: out.length / 2 / rate});
}
export function render_song(songJson: string) {
  const {rate, out} = mix(songJson), {peak} = loudness(out), k = peak > 0 ? .89 / peak : 1;
  const n = out.length / 2, bytes = new Uint8Array(44 + n * 6), v = new DataView(bytes.buffer);
  const tag = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); v.setUint32(4, bytes.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 6, true); v.setUint16(32, 6, true); v.setUint16(34, 24, true); tag(36, 'data'); v.setUint32(40, n * 6, true);
  for (let i = 0; i < n * 2; i++) { const q = Math.round(Math.max(-1, Math.min(1, out[i]! * k)) * 8388607); const o = 44 + i * 3; v.setUint8(o, q & 255); v.setUint8(o + 1, (q >> 8) & 255); v.setUint8(o + 2, (q >> 16) & 255); }
  return bytes;
}
