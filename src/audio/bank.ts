// Note cache: engine renders (one note or one drum hit) turned into AudioBuffers, keyed by instrument, parameters, pitch, velocity layer and length.
import { paramsKey } from './catalog';
import type { Hamon } from './hamon';

export const LAYERS = [.42, .7, .95];
const DURATIONS = [.1, .18, .3, .5, .8, 1.25, 2, 3.2, 5];
export type Need =
  | {kind: 'note'; inst: string; params: Record<string, number>; midi: number; layer: number; dur: number; exact?: boolean}
  | {kind: 'hit'; inst: string; params: Record<string, number>; hit: string; layer: number};
export const layerOf = (vel: number) => LAYERS.reduce((best, v, i) => Math.abs(v - vel) < Math.abs(LAYERS[best]! - vel) ? i : best, 0);
export const layerGain = (vel: number, layer: number) => Math.min(1.35, Math.max(.7, vel / LAYERS[layer]!));
/** Round a requested length up to a cached bucket, so a handful of renders cover many gate lengths. */
export function bucket(dur: number, exact = false) {
  if (exact) return Math.round(dur * 20) / 20;
  return DURATIONS.find(d => d >= dur * .92) ?? Math.round(dur * 4) / 4;
}
function hash(text: string) { let n = 2166136261; for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619); return n >>> 0; }
const familyOf = (n: Need) => n.kind === 'note' ? `n|${n.inst}|${n.midi}|${n.layer}|${bucket(n.dur, n.exact)}` : `h|${n.inst}|${n.hit}|${n.layer}`;
export const keyOf = (n: Need) => familyOf(n) + '|' + paramsKey(n.params);
const TARGET_DB = -21;
interface Entry { inst: string; pitched: boolean; vel: number; key: string; family: string; tag: string; buffer?: AudioBuffer; failed?: boolean; job?: number; bytes: number; used: number; }

export function createBank(ctx: BaseAudioContext, hamon: Hamon) {
  const entries = new Map<string, Entry>(), families = new Map<string, Entry[]>(), waiting = new Set<() => void>();
  let bytes = 0, renders = 0, clock = 0;
  const loud = new Map<string, {db: number; n: number}>();
  const MAX_BYTES = 360e6;
  const notify = () => { for (const fn of [...waiting]) fn(); };
  function store(e: Entry, data: Float32Array) {
    if (!data.length) { e.failed = true; return; }
    const frames = data.length >> 1, buffer = ctx.createBuffer(2, frames, ctx.sampleRate);
    const l = new Float32Array(frames), r = new Float32Array(frames);
    for (let i = 0; i < frames; i++) { l[i] = data[2 * i]!; r[i] = data[2 * i + 1]!; }
    buffer.copyToChannel(l, 0); buffer.copyToChannel(r, 1);
    if (e.pitched) {
      // Instruments are not loudness-matched at the source: measure each one's notes and trim to a common level.
      let sum = 0, n = 0;
      const limit = Math.min(frames, Math.round(ctx.sampleRate * .5));
      for (let i = 0; i < limit; i++) { const v = l[i]! * l[i]! + r[i]! * r[i]!; if (v > 1e-8) { sum += v / 2; n++; } }
      if (n > 64) {
        const db = 10 * Math.log10(sum / n) - 20 * Math.log10(e.vel), at = loud.get(e.inst) ?? {db: 0, n: 0};
        at.db = (at.db * at.n + db) / (at.n + 1); at.n++; loud.set(e.inst, at);
      }
    }
    e.buffer = buffer; e.bytes = frames * 8; bytes += e.bytes; renders++;
    const list = families.get(e.family) ?? [];
    list.push(e); families.set(e.family, list);
  }
  function evict(keep: Set<string>) {
    if (bytes < MAX_BYTES) return;
    const old = [...entries.values()].filter(e => e.buffer && !keep.has(e.key)).sort((a, b) => a.used - b.used);
    for (const e of old) {
      if (bytes < MAX_BYTES * .8) break;
      bytes -= e.bytes; entries.delete(e.key);
      const list = families.get(e.family); if (list) { list.splice(list.indexOf(e), 1); if (!list.length) families.delete(e.family); }
    }
  }
  /** Ask for a render (idempotent). Lower priority numbers render first. */
  function request(n: Need, priority: number, tag = ''): Entry {
    const key = keyOf(n), have = entries.get(key);
    if (have) { have.used = ++clock; return have; }
    const e: Entry = {inst: n.inst, pitched: n.kind === 'note' && !n.exact, vel: LAYERS[n.layer]!, key, family: familyOf(n), tag, bytes: 0, used: ++clock};
    entries.set(key, e);
    const seed = hash(key), rate = ctx.sampleRate, vel = LAYERS[n.layer]!;
    const job = n.kind === 'note'
      ? hamon.note(n.inst, n.params, n.midi, bucket(n.dur, n.exact), vel, seed, rate, priority, tag)
      : hamon.hit(n.inst, n.params, n.hit, vel, seed, rate, priority, tag);
    e.job = job.id;
    job.promise.then(data => { store(e, data); notify(); }, error => {
      if (String(error?.message) === 'cancelled') entries.delete(key); else e.failed = true;
      notify();
    });
    return e;
  }
  /** Buffer for this need: the exact render, else the newest render of the same note under other parameters. */
  function get(n: Need): AudioBuffer | undefined {
    const e = entries.get(keyOf(n));
    if (e?.buffer) { e.used = ++clock; return e.buffer; }
    const list = families.get(familyOf(n));
    return list?.[list.length - 1]?.buffer;
  }
  const isReady = (n: Need) => !!entries.get(keyOf(n))?.buffer || !!entries.get(keyOf(n))?.failed;
  function settled(needs: Need[]) { return needs.every(isReady); }
  /** Resolve when every need is rendered (or failed), or after timeoutMs. Returns how long it took. */
  function whenReady(needs: Need[], timeoutMs: number): Promise<{ms: number; ok: boolean}> {
    const start = performance.now();
    return new Promise(resolve => {
      const check = () => {
        if (settled(needs)) { cleanup(); resolve({ms: performance.now() - start, ok: true}); }
        else if (performance.now() - start > timeoutMs) { cleanup(); resolve({ms: performance.now() - start, ok: false}); }
      };
      const timer = setTimeout(check, timeoutMs + 5);
      const cleanup = () => { waiting.delete(check); clearTimeout(timer); };
      waiting.add(check); check();
    });
  }
  return {
    /** Gain that brings an instrument's notes to the common level (1 until measured). */
    trim(inst: string) { const at = loud.get(inst); return at ? Math.min(3, Math.max(.25, 10 ** ((TARGET_DB - at.db) / 20))) : 1; },
    request, get, isReady, whenReady, evict,
    get cached() { return renders; },
    get pending() { return [...entries.values()].filter(e => !e.buffer && !e.failed).length; },
    onChange(fn: () => void) { waiting.add(fn); return () => waiting.delete(fn); },
    forgetTag(match: (tag: string) => boolean) {
      for (const id of hamon.cancel(match)) void id;
    }
  };
}
export type Bank = ReturnType<typeof createBank>;
