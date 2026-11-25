// Client for the engine workers: a small pool, priority queue, cancellation of stale queued renders.
import { setCatalog, type InstrumentSpec } from './catalog';

export interface SongReport { lufs: number; true_peak_db: number; lra: number; seconds: number; }
interface Job { id: number; op: string; args: unknown[]; priority: number; tag: string; resolve(v: unknown): void; reject(e: Error): void; }
interface Slot { worker: Worker; busy: Job | null; ready: boolean; }

export function createHamon(workerUrl = '/worker.js', size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1))) {
  const slots: Slot[] = [], queue: Job[] = [];
  let next = 1, rendered = 0, renderMs = 0;
  const stats = {get rendered() { return rendered; }, get renderMs() { return renderMs; }, get queued() { return queue.length + slots.filter(s => s.busy).length; }};
  function pump() {
    for (const slot of slots) {
      if (slot.busy || !slot.ready || !queue.length) continue;
      queue.sort((a, b) => a.priority - b.priority || a.id - b.id);
      const job = queue.shift()!;
      slot.busy = job;
      slot.worker.postMessage({id: job.id, op: job.op, args: job.args});
    }
  }
  const ready = Promise.all(Array.from({length: size}, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(workerUrl, {type: 'module'}), slot: Slot = {worker, busy: null, ready: false};
    slots.push(slot);
    worker.onerror = e => { reject(new Error('Sound engine failed to start' + (e.message ? ': ' + e.message : ''))); };
    worker.onmessage = (e: MessageEvent<{id: number; result?: unknown; error?: string; ms?: number}>) => {
      const m = e.data;
      if (m.id === 0) { slot.ready = true; resolve(); pump(); return; }
      const job = slot.busy;
      slot.busy = null;
      if (job && job.id === m.id) {
        if (m.error) job.reject(new Error(m.error)); else { rendered++; renderMs += m.ms ?? 0; job.resolve(m.result); }
      }
      pump();
    };
  })));
  function call<T>(op: string, args: unknown[], priority = 0, tag = ''): {promise: Promise<T>; id: number} {
    const id = next++;
    const promise = new Promise<T>((resolve, reject) => { queue.push({id, op, args, priority, tag, resolve: resolve as (v: unknown) => void, reject}); });
    pump();
    return {promise, id};
  }
  return {
    ready, stats,
    async catalog(): Promise<InstrumentSpec[]> {
      await ready;
      const raw = JSON.parse(await call<string>('catalog', []).promise) as InstrumentSpec[] | {instruments: InstrumentSpec[]};
      const list = Array.isArray(raw) ? raw : raw.instruments;
      setCatalog(list);
      return list;
    },
    note: (id: string, params: Record<string, number>, midi: number, dur: number, vel: number, seed: number, rate: number, priority = 0, tag = '') =>
      call<Float32Array>('render_note', [id, JSON.stringify(params), midi, dur, vel, seed, rate], priority, tag),
    hit: (id: string, params: Record<string, number>, hit: string, vel: number, seed: number, rate: number, priority = 0, tag = '') =>
      call<Float32Array>('render_hit', [id, JSON.stringify(params), hit, vel, seed, rate], priority, tag),
    hallIr: (rate: number, seconds: number, seed: number) => call<Float32Array>('hall_ir', [rate, seconds, seed], -1).promise,
    song: (json: string) => call<Uint8Array>('render_song', [json], -1).promise,
    report: async (json: string) => JSON.parse(await call<string>('song_report', [json], -1).promise) as SongReport,
    /** Drop queued (not yet started) jobs whose tag matches. Returns their ids so callers can forget them. */
    cancel(match: (tag: string) => boolean) {
      const dropped: number[] = [];
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i]!.tag && match(queue[i]!.tag)) { dropped.push(queue[i]!.id); queue[i]!.reject(new Error('cancelled')); queue.splice(i, 1); }
      return dropped;
    },
    dispose() { for (const s of slots) s.worker.terminate(); }
  };
}
export type Hamon = ReturnType<typeof createHamon>;
let instance: Hamon | undefined;
/** The one engine pool shared by playback and export. */
export const sharedHamon = () => (instance ??= createHamon());
