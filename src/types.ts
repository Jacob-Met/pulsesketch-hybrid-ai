export type TrackId = 'synth' | 'bass' | 'drums' | 'pad';
export const TRACK_IDS: TrackId[] = ['synth', 'bass', 'drums', 'pad'];
export type DrumVoice = 'kick' | 'snare' | 'clap' | 'closedHat' | 'openHat' | 'rim';
export type InferenceMode = 'only_on_device' | 'prefer_on_device' | 'only_in_cloud';
export type Provider = 'local' | 'nano' | 'browser-model' | 'cloud';
export type MutationKind = 'bass' | 'drums' | 'chords' | 'patch' | 'variation';
export interface Step { active: boolean; note: number; notes?: number[]; velocity: number; probability: number; gate: number; drums?: DrumVoice[]; }
export interface Patch { oscillator: OscillatorType | 'fm'; cutoff: number; resonance: number; attack: number; decay: number; sustain: number; release: number; drive: number; detune: number; chorus: number; fmAmount: number; }
export interface Track { id: TrackId; name: string; muted: boolean; solo: boolean; volume: number; pan: number; length: number; steps: Step[]; patch: Patch; }
export interface Groove { id: string; name: string; bpm: number; swing: number; key: string; scale: 'minor' | 'major' | 'dorian'; seed: number; tracks: Record<TrackId, Track>; }
export interface ArrangementSection { name: string; bars: number; energy: number; description: string; groove: Groove; }
export interface Arrangement { title: string; sections: ArrangementSection[]; notes: string[]; source: Provider; }
export interface AiMetadata { provider: Provider; latencyMs: number; summary: string; offline: boolean; costLabel: string; }
export interface MutationResult extends AiMetadata { groove: Groove; }
export interface ArrangementResult extends AiMetadata { arrangement: Arrangement; }
export interface CritiqueResult extends AiMetadata { observations: string[]; }
export interface AiOptions { mode: InferenceMode; airplane: boolean; prompt?: string; }
export interface AiStatus extends AiMetadata { busy: boolean; }
export interface AppState { groove: Groove; playing: boolean; songPlaying: boolean; step: number; focusedTrack: TrackId; mode: InferenceMode; airplane: boolean; ai: AiStatus; arrangement: Arrangement | null; activeSection: number; view: 'scope' | 'fft'; message: string; firebaseStatus: string; exporting: boolean; canUndo: boolean; }
export interface UIActions {
  togglePlay(): void; playSong(): void; setBpm(value: number): void; setSwing(value: number): void;
  focusTrack(id: TrackId): void; toggleStep(id: TrackId, index: number, velocity?:number): void;
  setKnob(key: keyof Patch, value: number): void; toggleMute(id: TrackId): void; toggleSolo(id: TrackId): void;
  setVolume(id: TrackId, value: number): void; setLength(id: TrackId, value: number): void;
  noteOn(note: number): void; noteOff(note: number): void;
  mutate(kind: MutationKind, prompt?: string): void; arrange(prompt?: string): void; critique(): void;
  setMode(mode: InferenceMode): void; setAirplane(value: boolean): void;
  exportFile(format: 'wav' | 'mid' | 'json'): void; save(): void; reset(): void; undo(): void;
  setView(view: 'scope' | 'fft'): void; selectSection(index: number): void;
  getStereo(): AnalyserNode[]; getAnalyser(): AnalyserNode | null;
}
