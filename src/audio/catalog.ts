import type { Track, TrackId } from '../types';

export interface ParamSpec { id: string; name: string; min: number; max: number; default: number; unit: string; }
export interface InstrumentSpec { id: string; name: string; kind: string; role: string; params: ParamSpec[]; }

let current: InstrumentSpec[] = [];
const listeners = new Set<() => void>();
export const getCatalog = () => current;
export function setCatalog(list: InstrumentSpec[]) {
  current = list.map(i => ({...i, kind: String(i.kind)}));
  for (const fn of listeners) fn();
}
export function onCatalog(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
export const spec = (id: string) => current.find(i => i.id === id);
export const isKitSpec = (s: InstrumentSpec | undefined) => !!s && /drum/i.test(s.kind);
/** True when the track's instrument is a drum kit whose steps address named hits. Before the catalog loads, the drums track counts as a kit. */
export function isKit(track: Pick<Track, 'id' | 'instrument'>) {
  const s = spec(track.instrument);
  return s ? isKitSpec(s) : track.id === 'drums';
}
/** Which engine roles each track may pick from. */
export const trackRoles: Record<TrackId, string[]> = {
  drums: ['drums'], bass: ['bass'], keys: ['keys', 'pluck'], lead: ['lead', 'pluck', 'keys'], pad: ['pad', 'keys'], perc: ['perc', 'drums', 'fx']
};
export function choices(id: TrackId) {
  const roles = trackRoles[id];
  return current.filter(i => roles.includes(i.role)).sort((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role));
}
/** First catalog instrument whose id or name contains one of the preferred words, within the roles the track accepts. */
export function pick(id: TrackId, ...prefs: string[]) {
  const list = choices(id);
  for (const word of prefs) {
    const hit = list.find(i => i.id === word) ?? list.find(i => i.id.includes(word) || i.name.toLowerCase().includes(word));
    if (hit) return hit;
  }
  return list[0];
}
export function defaults(instrument: string): Record<string, number> {
  return Object.fromEntries((spec(instrument)?.params ?? []).map(p => [p.id, p.default]));
}
export const fromFraction = (p: ParamSpec, f: number) => p.min + (p.max - p.min) * Math.min(1, Math.max(0, f));
export const toFraction = (p: ParamSpec, v: number) => p.max === p.min ? 0 : Math.min(1, Math.max(0, (v - p.min) / (p.max - p.min)));
/** Apply fraction hints ({cutoff: .4}) to an instrument's defaults; hints for parameters the instrument lacks are ignored. */
export function tuned(instrument: string, hints: Record<string, number> = {}) {
  const out = defaults(instrument), s = spec(instrument);
  for (const [key, f] of Object.entries(hints)) {
    const p = s?.params.find(q => q.id === key) ?? s?.params.find(q => q.id.includes(key));
    if (p) out[p.id] = fromFraction(p, f);
  }
  return out;
}
export const paramsKey = (params: Record<string, number>) =>
  Object.keys(params).sort().map(k => k + '=' + (Math.round(params[k]! * 1000) / 1000)).join(',');
/** Riser and impact instruments for section transitions. */
export function fxInstrument(kind: 'riser' | 'impact') {
  const list = current.filter(i => i.role === 'fx');
  return (list.find(i => i.id.includes(kind)) ?? list.find(i => i.name.toLowerCase().includes(kind)))?.id ?? kind;
}
