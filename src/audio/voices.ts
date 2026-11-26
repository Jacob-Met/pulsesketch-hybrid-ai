import type { DrumVoice, Track } from '../types';
import { clamp } from './pattern';
type Ctx = BaseAudioContext;
export type Release = (end: number, fast?: boolean) => void;
const floor = .0001;
const frequency = (note: number) => 440 * 2 ** ((note - 69) / 12);
export function createRack(ctx: Ctx) {
  const mix = ctx.createGain();
  mix.gain.value = .81;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 7;
  comp.attack.value = .003; comp.release.value = .14;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  const output = ctx.createGain(), safety = ctx.createWaveShaper();
  const transfer = new Float32Array(1025);
  for (let i = 0; i < transfer.length; i++) {
    const input = i / 512 - 1, abs = Math.abs(input);
    transfer[i] = abs <= .72 ? input : Math.sign(input) * (.72 + .22 * Math.tanh((abs - .72) / .22));
  }
  safety.curve = transfer;
  mix.connect(comp).connect(safety).connect(analyser).connect(output).connect(ctx.destination);
  const splitter = ctx.createChannelSplitter(2);
  const stereo = [ctx.createAnalyser(), ctx.createAnalyser()];
  safety.connect(splitter); stereo.forEach((node,i)=>splitter.connect(node,i));
  const stats = {activeVoices: 0, peakVoices: 0, endedVoices: 0};
  const delay = ctx.createDelay(.06);
  delay.delayTime.value = .016;
  const mod = ctx.createOscillator(), depth = ctx.createGain();
  mod.frequency.value = .71; depth.gain.value = .0028;
  mod.connect(depth).connect(delay.delayTime); mod.start();
  const width = ctx.createStereoPanner();
  width.pan.value = .66;
  delay.connect(width).connect(mix);
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  let seed = 137;
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    samples[i] = seed / 2147483648;
  }
  function makeOutput(track: Track, level: number, time: number) {
    const pan = ctx.createStereoPanner(), amp = ctx.createGain();
    pan.pan.value = clamp(track.pan, -1, 1);
    amp.gain.setValueAtTime(level * clamp(track.volume, 0, 1), time);
    amp.connect(pan).connect(mix);
    let send: GainNode | undefined;
    if (track.id !== 'drums' && track.patch.chorus > 0) {
      send = ctx.createGain();
      send.gain.value = .34 * track.patch.chorus;
      pan.connect(send).connect(delay);
    }
    stats.activeVoices++;
    stats.peakVoices = Math.max(stats.peakVoices, stats.activeVoices);
    return {amp, end() {
      amp.disconnect(); pan.disconnect(); send?.disconnect();
      stats.activeVoices--; stats.endedVoices++;
    }};
  }
  function pitched(track: Track, note: number, vel: number, t: number, gate?: number): Release {
    const p = track.patch, bass = track.id === 'bass', pad = track.id === 'pad';
    const peak = clamp(vel, .001, 1) ** .8 * (bass ? .49 : pad ? .14 : .21);
    const out = makeOutput(track, peak, t), envelope = ctx.createGain(), filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoff = clamp(p.cutoff, 48, ctx.sampleRate * .45);
    filter.frequency.setValueAtTime(clamp(cutoff * (bass ? 2.2 : 1.25), 50, ctx.sampleRate * .46), t);
    filter.frequency.exponentialRampToValueAtTime(cutoff * (bass ? .55 : .88), t + clamp(p.decay, .03, 2));
    filter.Q.value = clamp(p.resonance, .3, 16);
    filter.connect(envelope).connect(out.amp);
    const sources: OscillatorNode[] = [];
    const hz = clamp(frequency(note), 13, ctx.sampleRate * .2);
    function osc(shape: OscillatorType, freq: number, detune: number, gain: number, dest: AudioNode | AudioParam) {
      const o = ctx.createOscillator(), level = ctx.createGain();
      o.type = shape; o.frequency.value = freq; o.detune.value = detune; level.gain.value = gain;
      o.connect(level);
      if (dest instanceof AudioParam) level.connect(dest); else level.connect(dest);
      sources.push(o); o.start(t); return o;
    }
    const shape = p.oscillator === 'custom' ? 'sawtooth' : p.oscillator;
    if (shape === 'fm') {
      const carrier = osc('sine', hz, 0, .78, filter);
      osc('sine', hz * 2, 0, hz * (p.fmAmount * 3 + .1), carrier.frequency);
      osc('triangle', hz, p.detune, .23, filter);
    } else {
      osc(shape, hz, bass ? 0 : -p.detune * .5, bass ? .56 : .6, filter);
      osc(bass ? 'sine' : pad ? 'triangle' : shape, bass && hz >= 62 ? hz * .5 : hz, bass ? 0 : p.detune, bass ? .68 : .42, filter);
      if (pad) osc('sine', hz * 2, -3, .14, filter);
    }
    if (p.drive > .001) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = driveCurve(p.drive); filter.disconnect(envelope);
      filter.connect(shaper).connect(envelope);
    }
    const attack = clamp(p.attack, .003, 4), decay = clamp(p.decay, .01, 4), sustain = clamp(p.sustain, .015, 1);
    const g = envelope.gain;
    g.setValueAtTime(floor, t);
    g.linearRampToValueAtTime(1, t + attack);
    g.exponentialRampToValueAtTime(sustain, t + attack + decay);
    const release: Release = (end, fast) => {
      const age = Math.max(0, end - t);
      const v = age < attack ? floor + (1 - floor) * age / attack : sustain ** Math.min(1, (age - attack) / decay);
      g.cancelScheduledValues(end);
      if (age <= attack) g.linearRampToValueAtTime(Math.max(floor, v), end);
      else g.exponentialRampToValueAtTime(Math.max(floor, v), end);
      const tail = fast ? .018 : clamp(p.release, .018, 4);
      g.exponentialRampToValueAtTime(floor, end + tail);
      for (const o of sources) o.stop(end + tail + .006);
    };
    sources[sources.length - 1]!.onended = () => {
      for (const source of sources) source.disconnect();
      filter.disconnect(); envelope.disconnect(); out.end();
    };
    if (gate !== undefined) release(t + gate);
    return release;
  }
  function drum(track: Track, voice: DrumVoice, vel: number, t: number) {
    const out = makeOutput(track, vel ** .8, t);
    let parts = 0;
    function hit(source: AudioScheduledSourceNode, filter: AudioNode | null, level: number, duration: number, clap = false) {
      const amp = ctx.createGain(), g = amp.gain;
      source.connect(filter ?? amp); filter?.connect(amp); amp.connect(out.amp);
      parts++;
      source.onended = () => {
        source.disconnect(); filter?.disconnect(); amp.disconnect();
        if (--parts === 0) out.end();
      };
      g.setValueAtTime(floor, t); g.linearRampToValueAtTime(level, t + .002);
      if (clap) for (const off of [.009, .019]) {
        g.exponentialRampToValueAtTime(level * .13, t + off);
        g.linearRampToValueAtTime(level * .87, t + off + .002);
      }
      g.exponentialRampToValueAtTime(floor, t + duration);
      source.start(t); source.stop(t + duration + .003);
    }
    function tone(from: number, to: number, bend: number, duration: number, level: number, shape: OscillatorType = 'sine') {
      const o = ctx.createOscillator(); o.type = shape;
      o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + bend);
      hit(o, null, level, duration);
    }
    function hiss(type: BiquadFilterType, hz: number, q: number, length: number, level: number) {
      const n = ctx.createBufferSource(), f = ctx.createBiquadFilter();
      n.buffer = noise; n.loop = true; n.playbackRate.value = 1 + .13 * Math.sin(t * 174);
      f.type = type; f.frequency.value = Math.min(hz, ctx.sampleRate * .45); f.Q.value = q;
      hit(n, f, level, length, voice === 'clap');
    }
    switch (voice) {
      case 'kick': tone(148, 48, .048, .39, .95); hiss('lowpass', 1900, .7, .016, .12); break;
      case 'snare': tone(202, 130, .06, .14, .37, 'triangle'); hiss('highpass', 1250, .65, .21, .49); break;
      case 'clap': hiss('bandpass', 1750, .82, .24, .75); break;
      case 'closedHat': case 'openHat':
        hiss('highpass', 6900, .62, voice === 'openHat' ? .37 : .064, voice === 'openHat' ? .27 : .24); break;
      case 'rim': tone(870, 610, .014, .045, .32, 'triangle'); tone(1540, 1190, .012, .031, .18); break;
    }
  }
  return {analyser, stereo, pitched, drum, stats, disconnect() {
    const end = ctx.currentTime + .012;
    output.gain.setValueAtTime(1, ctx.currentTime);
    output.gain.linearRampToValueAtTime(0, end);
    mod.onended = () => {splitter.disconnect(); stereo.forEach(n=>n.disconnect()); analyser.disconnect(); output.disconnect();};
    mod.stop(end);
  }};
}
const curves = new Map<number, Float32Array<ArrayBuffer>>();
function driveCurve(drive: number) {
  const index = Math.round(clamp(drive, 0, 1) * 32), cached = curves.get(index);
  if (cached) return cached;
  const curve = new Float32Array(257), k = 1 + index * .105;
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(k * (i / 128 - 1)) / Math.tanh(k);
  curves.set(index, curve); return curve;
}
