// Web Worker that owns one copy of the Hamon audio engine (WASM). Jobs arrive as {id, op, args}.
import * as pkg from 'hamon-audio-pkg';

type Api = Record<string, (...args: never[]) => unknown> & {default?: (input?: unknown) => Promise<unknown>};
const api = pkg as unknown as Api;
const ready = (async () => {
  if (typeof api.default === 'function') await api.default({module_or_path: new URL('hamon_audio_web_bg.wasm', self.location.href)});
})();
const scope = self as unknown as {postMessage(message: unknown, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null};
scope.onmessage = async (e: MessageEvent<{id: number; op: string; args: unknown[]}>) => {
  const {id, op, args} = e.data;
  try {
    await ready;
    const fn = api[op] as unknown as (...a: unknown[]) => unknown;
    if (typeof fn !== 'function') throw new Error('Unknown engine call ' + op);
    const started = performance.now(), result = fn(...args);
    const transfer: Transferable[] = result instanceof Float32Array || result instanceof Uint8Array ? [result.buffer as ArrayBuffer] : [];
    scope.postMessage({id, result, ms: performance.now() - started}, transfer);
  } catch (error) {
    scope.postMessage({id, error: error instanceof Error ? error.message : String(error)});
  }
};
scope.postMessage({id: 0, result: 'ready'});
