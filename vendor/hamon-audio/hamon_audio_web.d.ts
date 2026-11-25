/* tslint:disable */
/* eslint-disable */

/**
 * JSON of the instrument catalog: `{instruments:[{id,name,role,kind,params:[..]}], hits:[..]}`.
 */
export function catalog(): string;

/**
 * Interleaved stereo hall impulse response for a ConvolverNode.
 */
export function hall_ir(rate: number, seconds: number, seed: number): Float32Array;

/**
 * One drum hit, interleaved stereo; empty if the instrument or hit is unknown.
 */
export function render_hit(id: string, params_json: string, hit_name: string, vel: number, seed: number, rate: number): Float32Array;

/**
 * One pitched note, interleaved stereo; empty if the instrument is unknown.
 */
export function render_note(id: string, params_json: string, midi: number, dur_s: number, vel: number, seed: number, rate: number): Float32Array;

/**
 * Whole song to a mastered 24-bit WAV. Throws on invalid song JSON.
 */
export function render_song(song_json: string): Uint8Array;

/**
 * `{lufs, true_peak_db, lra, seconds}` of the mastered render. Throws on invalid song JSON.
 */
export function song_report(song_json: string): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly catalog: (a: number) => void;
    readonly hall_ir: (a: number, b: number, c: number, d: number) => void;
    readonly render_hit: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => void;
    readonly render_note: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => void;
    readonly render_song: (a: number, b: number, c: number) => void;
    readonly song_report: (a: number, b: number, c: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export2: (a: number, b: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number, d: number) => number;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
