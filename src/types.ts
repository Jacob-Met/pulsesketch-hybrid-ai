export type TrackId = 'drums' | 'bass' | 'keys' | 'lead' | 'pad' | 'perc';
export const TRACK_IDS: TrackId[] = ['drums', 'bass', 'keys', 'lead', 'pad', 'perc'];
export const HITS = ['kick', 'snare', 'clap', 'closed_hat', 'open_hat', 'crash', 'ride', 'tom_low', 'tom_high', 'rim', 'shaker', 'conga'] as const;
export type DrumVoice = (typeof HITS)[number];
export type InferenceMode = 'only_on_device' | 'prefer_on_device' | 'only_in_cloud';
export type Provider = 'local' | 'nano' | 'browser-model' | 'cloud';
export type MutationKind = 'bass' | 'drums' | 'chords' | 'patch' | 'variation';
export interface Step { active: boolean; note: number; notes?: number[]; velocity: number; probability: number; gate: number; drums?: DrumVoice[]; /** Velocity of each hit in drums, when they differ from velocity. */ vels?: number[]; }
/** One mixer channel: an engine instrument, its parameter values (absolute units) and the pattern it plays. */
export interface Track { id: TrackId; name: string; instrument: string; params: Record<string, number>; muted: boolean; solo: boolean; volume: number; pan: number; reverb: number; delay: number; duck: number; length: number; steps: Step[]; }
export interface Master { tape: number; width: number; }
export interface Groove { id: string; name: string; bpm: number; swing: number; key: string; scale: 'minor' | 'major' | 'dorian'; seed: number; tracks: Record<TrackId, Track>; master?: Master; }
/** Transition material the engine adds around a section: riser into its end, impact and crash on its downbeat, a snare fill into the next section. */
export interface SectionFx { riser?: number; impact?: boolean; crash?: boolean; fill?: boolean; }
/** A parameter sweep across a section. from/to are fractions (0..1) of the parameter's range. */
export interface Automation { track: TrackId; param: string; from: number; to: number; }
/** pages: one bar-sized groove per bar of the section, cycling; groove is the one shown in the editor (page 0). */
export interface ArrangementSection { name: string; bars: number; energy: number; description: string; groove: Groove; pages?: Groove[]; automation?: Automation[]; fx?: SectionFx; }
export interface Arrangement { title: string; sections: ArrangementSection[]; notes: string[]; source: Provider; }
export interface AiMetadata { provider: Provider; latencyMs: number; summary: string; offline: boolean; costLabel: string; }
export interface MutationResult extends AiMetadata { groove: Groove; }
export interface ArrangementResult extends AiMetadata { arrangement: Arrangement; }
export interface CritiqueResult extends AiMetadata { observations: string[]; }
export interface AiOptions { mode: InferenceMode; airplane: boolean; prompt?: string; }
export interface AiStatus extends AiMetadata { busy: boolean; }
export interface SoundStatus { engine: string; ready: boolean; pending: number; cached: number; }
export interface SongInfo { id: string; name: string; blurb: string; }
export interface AppState { groove: Groove; playing: boolean; songPlaying: boolean; step: number; focusedTrack: TrackId; pen: DrumVoice; mode: InferenceMode; airplane: boolean; ai: AiStatus; arrangement: Arrangement | null; activeSection: number; view: 'scope' | 'fft'; message: string; firebaseStatus: string; exporting: boolean; canUndo: boolean; sound: SoundStatus; }
export type SendKind = 'reverb' | 'delay' | 'duck';
export interface UIActions {
  togglePlay(): void; playSong(): void; setBpm(value: number): void; setSwing(value: number): void;
  focusTrack(id: TrackId): void; toggleStep(id: TrackId, index: number): void;
  setParam(key: string, value: number): void; setInstrument(id: TrackId, instrument: string): void; setSend(kind: SendKind, value: number): void; setPen(hit: DrumVoice): void;
  toggleMute(id: TrackId): void; toggleSolo(id: TrackId): void;
  setVolume(id: TrackId, value: number): void; setLength(id: TrackId, value: number): void;
  noteOn(note: number): void; noteOff(note: number): void;
  mutate(kind: MutationKind, prompt?: string): void; arrange(prompt?: string): void; critique(): void;
  setMode(mode: InferenceMode): void; setAirplane(value: boolean): void;
  exportFile(format: 'wav' | 'mid' | 'json'): void; save(): void; reset(): void; undo(): void;
  loadSong(id: string): void; songs(): SongInfo[];
  setView(view: 'scope' | 'fft'): void; selectSection(index: number): void;
  getAnalyser(): AnalyserNode | null;
}
