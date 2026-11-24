import { TRACK_IDS, type Groove, type TrackId } from '../types';
import { clamp, scanStep, sections, stepLength, type ExportOptions } from './pattern';
import { createRack } from './voices';

export async function renderWav(groove: Groove, options: ExportOptions & {sampleRate?: number} = {}): Promise<Blob> {
  const parts = sections(groove, options);
  const rate = clamp(Math.round(options.sampleRate ?? 44100), 8000, 96000);
  const duration = parts.reduce((s, p) => s + p.bars * 240 / clamp(p.groove.bpm, 60, 180), 0);
  const tail = Math.max(.48, ...parts.flatMap(({groove: g}) => TRACK_IDS.map(id => {
    const track = g.tracks[id];
    const gates = track.steps.filter(step => step.active).map(step => clamp(step.gate, .05, 16));
    return clamp(track.patch.release, .018, 4) + Math.max(0, ...gates) * 15 / clamp(g.bpm, 60, 180);
  })));
  const ctx = new OfflineAudioContext(2, Math.ceil((duration + tail + .04) * rate), rate);
  const rack = createRack(ctx);
  let t = .008;
  for (const part of parts) for (let i = 0; i < part.bars * 16; i++) {
    scanStep(part.groove, i, (track, note, vel, gate, drum) => {
      if (drum) rack.drum(track, drum, vel, t); else rack.pitched(track, note, vel, t, gate);
    });
    t += stepLength(part.groove, i);
  }
  const audio = await ctx.startRendering();
  const frames = audio.length, bytes = new ArrayBuffer(44 + frames * 4), data = new DataView(bytes);
  const label = (at: number, str: string) => [...str].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  label(0, 'RIFF'); data.setUint32(4, bytes.byteLength - 8, true); label(8, 'WAVE');
  label(12, 'fmt '); data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 2, true);
  data.setUint32(24, rate, true); data.setUint32(28, rate * 4, true); data.setUint16(32, 4, true); data.setUint16(34, 16, true);
  label(36, 'data'); data.setUint32(40, frames * 4, true);
  const l = audio.getChannelData(0), r = audio.getChannelData(1);
  for (let i = 0; i < frames; i++) {
    data.setInt16(44 + i * 4, Math.round(clamp(l[i]!, -1, 1) * 32767), true);
    data.setInt16(46 + i * 4, Math.round(clamp(r[i]!, -1, 1) * 32767), true);
  }
  return new Blob([bytes], {type: 'audio/wav'});
}

type Event = {tick: number; bytes: number[]};
const ppq = 480;
function vlq(n: number) {
  const bytes = [n & 127];
  while ((n = Math.floor(n / 128)) > 0) bytes.unshift((n & 127) | 128);
  return bytes;
}
function chunk(events: Event[], end: number) {
  events.sort((a, b) => a.tick - b.tick || Number((b.bytes[0]! & 0xf0) === 0x80) - Number((a.bytes[0]! & 0xf0) === 0x80));
  const out: number[] = [], tag = [77, 84, 114, 107];
  let tick = 0;
  for (const e of events) {out.push(...vlq(e.tick - tick), ...e.bytes); tick = e.tick;}
  out.push(...vlq(Math.max(0, end - tick)), 255, 47, 0);
  const n = out.length;
  return new Uint8Array(tag.concat([n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255], out));
}
export function renderMidi(groove: Groove, options: ExportOptions = {}): Blob {
  const channels: Record<TrackId, number> = {synth: 0, bass: 1, drums: 9, pad: 2};
  const programs = {synth: 81, bass: 38, drums: 0, pad: 89};
  const master: Event[] = [{tick: 0, bytes: [255, 88, 4, 4, 2, 24, 8]}];
  const tracks = Object.fromEntries(TRACK_IDS.map(id => {
    const name = Array.from(new TextEncoder().encode(groove.tracks[id].name));
    const events: Event[] = [{tick: 0, bytes: [255, 3, ...vlq(name.length), ...name]}];
    if (id !== 'drums') events.push({tick: 0, bytes: [192 | channels[id], programs[id]]});
    return [id, events];
  })) as Record<TrackId, Event[]>;
  const pending = new Map<number, Event>();
  const parts = sections(groove, options);
  let mapEnd = 0;
  const tempoMap = parts.map(part => {
    mapEnd += part.bars * 4 * ppq;
    return {end: mapEnd, ticksPerSecond: clamp(part.groove.bpm, 60, 180) / 60 * ppq};
  });
  // A gate measured in seconds can extend into a section with a different tempo.
  function gateEnd(tick: number, seconds: number, section: number) {
    let position = tick;
    for (let i = section; i < tempoMap.length; i++) {
      const segment = tempoMap[i]!;
      const available = (segment.end - position) / segment.ticksPerSecond;
      if (seconds <= available || i === tempoMap.length - 1) {
        return Math.max(tick + 1, Math.round(position + seconds * segment.ticksPerSecond));
      }
      seconds -= available;
      position = segment.end;
    }
    return tick + 1;
  }
  let first = 0;
  for (const [section, part] of parts.entries()) {
    const g = part.groove, tempo = Math.round(60000000 / clamp(g.bpm, 60, 180));
    master.push({tick: first, bytes: [255, 81, 3, tempo >>> 16, tempo >>> 8 & 255, tempo & 255]});
    for (const id of TRACK_IDS) {
      const tr = g.tracks[id], cc = 176 | channels[id];
      tracks[id].push({tick: first, bytes: [cc, 7, Math.round(clamp(tr.volume, 0, 1) * 127)]}, {tick: first, bytes: [cc, 10, Math.round((clamp(tr.pan, -1, 1) + 1) * 63.5)]});
    }
    for (let i = 0; i < part.bars * 16; i++) {
      const tick = first + Math.round(ppq / 4 * (i + (i % 2) * clamp(g.swing, 0, .75) * .5));
      scanStep(g, i, (track, n, vel, gate) => {
        const ch = channels[track.id], key = clamp(Math.round(n), 0, 127), events = tracks[track.id];
        const prior = pending.get(ch * 128 + key);
        if (prior && prior.tick > tick) prior.tick = tick;
        const end = {tick: gateEnd(tick, gate, section), bytes: [128 | ch, key, 0]};
        events.push({tick, bytes: [144 | ch, key, Math.max(1, Math.round(clamp(vel, 0, 1) * 127))]}, end);
        pending.set(ch * 128 + key, end);
      });
    }
    first += part.bars * 4 * ppq;
  }
  return new Blob([new Uint8Array([77,84,104,100,0,0,0,6,0,1,0,5,1,224]), chunk(master, first), ...TRACK_IDS.map(id => chunk(tracks[id], first))], {type: 'audio/midi'});
}
