// The Web Audio mix bus: per-track level and pan, hall reverb send, tempo-synced delay send,
// kick-driven sidechain on the tracks that ask for it, then a glue compressor and a brick-wall limiter.
import { TRACK_IDS, type Groove, type TrackId } from '../types';
import { clamp } from './pattern';

interface Strip { input: GainNode; pan: StereoPannerNode; duck: GainNode; reverb: GainNode; delay: GainNode; sig: string; }
export function createMixer(ctx: BaseAudioContext, ir: AudioBuffer | null, bpm = 120) {
  const master = ctx.createGain();
  master.gain.value = .9;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -16; glue.knee.value = 8; glue.ratio.value = 3; glue.attack.value = .02; glue.release.value = .18;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2.5; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = .001; limiter.release.value = .06;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  const output = ctx.createGain();
  master.connect(glue).connect(limiter).connect(analyser).connect(output).connect(ctx.destination);
  // Reverb: sends are high-passed so the hall never muddies the low end.
  const verbIn = ctx.createBiquadFilter(), verb = ctx.createConvolver(), verbOut = ctx.createGain();
  verbIn.type = 'highpass'; verbIn.frequency.value = 230;
  verbOut.gain.value = .95;
  if (ir) verb.buffer = ir;
  verbIn.connect(verb).connect(verbOut).connect(master);
  // Delay: dotted eighth, darker on every repeat.
  const delayIn = ctx.createGain(), delay = ctx.createDelay(2), feedback = ctx.createGain(), tone = ctx.createBiquadFilter(), delayOut = ctx.createGain();
  tone.type = 'lowpass'; tone.frequency.value = 3200; feedback.gain.value = .38; delayOut.gain.value = .8;
  delayIn.connect(delay); delay.connect(tone).connect(feedback).connect(delay); tone.connect(delayOut).connect(master);
  delayOut.connect(verbIn);
  function setTempo(value: number) { delay.delayTime.value = clamp(60 / clamp(value, 60, 180) * .75, .05, 1.9); }
  setTempo(bpm);
  const strips = {} as Record<TrackId, Strip>;
  for (const id of TRACK_IDS) {
    const input = ctx.createGain(), pan = ctx.createStereoPanner(), duck = ctx.createGain(), reverb = ctx.createGain(), delaySend = ctx.createGain();
    reverb.gain.value = 0; delaySend.gain.value = 0;
    input.connect(pan); pan.connect(duck).connect(master);
    pan.connect(reverb).connect(verbIn); pan.connect(delaySend).connect(delayIn);
    strips[id] = {input, pan, duck, reverb, delay: delaySend, sig: ''};
  }
  const depth: Record<TrackId, number> = {drums: 0, bass: 0, keys: 0, lead: 0, pad: 0, perc: 0};
  /** Apply a groove's mix settings from time `when` on (immediately when omitted). */
  function apply(g: Groove, when = ctx.currentTime) {
    setTempo(g.bpm);
    for (const id of TRACK_IDS) {
      const t = g.tracks[id], s = strips[id];
      const sig = [t.volume, t.pan, t.reverb, t.delay, t.duck].join();
      if (sig === s.sig) continue;
      s.sig = sig; depth[id] = clamp(t.duck, 0, 1);
      s.input.gain.setValueAtTime(clamp(t.volume, 0, 1) * 1.15, when);
      s.pan.pan.setValueAtTime(clamp(t.pan, -1, 1), when);
      s.reverb.gain.setValueAtTime(clamp(t.reverb, 0, 1) * .8, when);
      s.delay.gain.setValueAtTime(clamp(t.delay, 0, 1) * .6, when);
    }
  }
  /** Sidechain: dip every ducked track as a kick lands, then let it breathe back. */
  function kick(when: number) {
    for (const id of TRACK_IDS) {
      const d = depth[id];
      if (d <= 0) continue;
      const p = strips[id].duck.gain;
      if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(when); else p.cancelScheduledValues(when);
      p.linearRampToValueAtTime(1 - .85 * d, when + .006);
      p.setTargetAtTime(1, when + .02, .075);
    }
  }
  return {
    input: (id: TrackId) => strips[id].input, apply, kick, setTempo, analyser,
    disconnect() {
      const end = ctx.currentTime + .012;
      output.gain.setValueAtTime(1, ctx.currentTime);
      output.gain.linearRampToValueAtTime(0, end);
      setTimeout(() => { try { analyser.disconnect(); output.disconnect(); } catch { /* already gone */ } }, 40);
    }
  };
}
export type Mixer = ReturnType<typeof createMixer>;
