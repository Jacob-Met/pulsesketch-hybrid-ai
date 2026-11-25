// Builds the JSON the engine's render_song expects, from the pattern or the whole arrangement.
import { type Groove, type Track, type TrackId } from '../types';
import { fxInstrument, paramsKey } from './catalog';
import { partStepLength, partSteps, scanFx, scanPart, type Part } from './pattern';

interface SongTrack { id: string; instrument: string; params: Record<string, number>; gain_db: number; pan: number; reverb: number; delay: number; duck: number; width: number; }
interface SongEvent { track: string; t: number; midi?: number; dur?: number; hit?: string; vel: number; }
const WIDTH: Record<TrackId, number> = {drums: 1, bass: .9, keys: 1.15, lead: 1.1, pad: 1.45, perc: 1.2};
const db = (v: number) => Math.max(-60, 20 * Math.log10(Math.max(v, .001)));

export function buildSong(list: Part[], master: Groove['master'] = {tape: .2, width: 1.1}, rate = 48000, seed = 7) {
  const tracks = new Map<string, SongTrack>(), events: SongEvent[] = [];
  const bpm = list[0]?.bpm ?? 120;
  function trackFor(t: Track) {
    const key = [t.id, t.instrument, paramsKey(t.params), Math.round(t.volume * 100), Math.round(t.pan * 100), Math.round(t.reverb * 100), Math.round(t.delay * 100), Math.round(t.duck * 100)].join('|');
    let def = tracks.get(key);
    if (!def) {
      def = {id: t.id + tracks.size, instrument: t.instrument, params: t.params, gain_db: Math.round(db(t.volume) * 10) / 10, pan: t.pan, reverb: t.reverb, delay: t.delay, duck: t.id === 'drums' ? 0 : t.duck, width: WIDTH[t.id]};
      tracks.set(key, def);
    }
    return def.id;
  }
  const fxTrack = (kind: 'riser' | 'impact') => {
    const key = 'fx|' + kind;
    let def = tracks.get(key);
    if (!def) { def = {id: 'fx_' + kind, instrument: fxInstrument(kind), params: {}, gain_db: kind === 'riser' ? -8 : -5, pan: 0, reverb: .35, delay: 0, duck: 0, width: 1.3}; tracks.set(key, def); }
    return def.id;
  };
  let t0 = 0;
  for (const part of list) {
    const steps = partSteps(part);
    let at = t0;
    for (let s = 0; s < steps; s++) {
      const when = at;
      scanPart(part, s, (track, note, vel, gate, drum) => {
        const id = trackFor(track);
        if (drum) events.push({track: id, t: when, hit: drum, vel});
        else events.push({track: id, t: when, midi: note, dur: Math.round(gate * 1000) / 1000, vel});
      });
      scanFx(part, s, e => {
        if (e.kind === 'hit') events.push({track: trackFor(part.grooves[0]!.tracks.drums), t: when, hit: e.hit!, vel: e.vel});
        else events.push({track: fxTrack(e.kind), t: when, midi: e.kind === 'riser' ? 60 : 36, dur: Math.round(e.dur * 1000) / 1000, vel: e.vel});
      });
      at += partStepLength(part, s);
    }
    t0 = at;
  }
  for (const e of events) e.t = Math.round(e.t * 10000) / 10000;
  return {bpm, rate, seed, tracks: [...tracks.values()], events, master: {lufs: -14, ceiling_db: -1, tape: master?.tape ?? .2, width: master?.width ?? 1.1}};
}
export const songJsonText = (list: Part[], master?: Groove['master']) => JSON.stringify(buildSong(list, master));
export const songSeconds = (list: Part[]) => list.reduce((n, p) => n + p.grooves.reduce((m, _g, bar) => m + Array.from({length: 16}, (_, s) => partStepLength(p, bar * 16 + s)).reduce((a, b) => a + b, 0), 0), 0);
