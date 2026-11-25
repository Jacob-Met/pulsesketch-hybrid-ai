import { choices, defaults, pick, spec } from './audio/catalog';
import { TRACK_IDS, type Arrangement, type Groove } from './types';

/** Make a saved or generated groove playable with the current catalog: unknown instruments fall back to the role's default, parameters are clamped to range. */
export function repairGroove(g: Groove) {
  for (const id of TRACK_IDS) {
    const t = g.tracks[id];
    if (!spec(t.instrument)) {
      const fallback = pick(id) ?? choices(id)[0];
      if (fallback) { t.instrument = fallback.id; t.params = defaults(fallback.id); }
    }
    const s = spec(t.instrument);
    if (!s) continue;
    const next: Record<string, number> = {};
    for (const p of s.params) {
      const v = t.params[p.id];
      next[p.id] = typeof v === 'number' && Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.default;
    }
    t.params = next;
  }
  return g;
}
export function repairArrangement(a: Arrangement) {
  for (const s of a.sections) { repairGroove(s.groove); s.pages?.forEach(repairGroove); }
  return a;
}
