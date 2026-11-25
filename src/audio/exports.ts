import { TRACK_IDS, type Groove, type TrackId } from '../types';
import { isKit } from './catalog';
import { sharedHamon } from './hamon';
import { clamp, drumNotes, parts as buildParts, partSteps, scanPart, type ExportOptions } from './pattern';
import { songJsonText } from './songjson';

/** Mastered 24-bit WAV from the Hamon engine: the whole arrangement, or four bars of the pattern. */
export async function renderWav(groove: Groove, options: ExportOptions = {}): Promise<Blob> {
  const hamon = sharedHamon();
  await hamon.ready;
  const bytes = await hamon.song(songJsonText(buildParts(groove, options), groove.master));
  return new Blob([bytes as BlobPart], {type: 'audio/wav'});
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
const programs: Record<TrackId, number> = {drums: 0, bass: 38, keys: 4, lead: 81, pad: 89, perc: 0};
export function renderMidi(groove: Groove, options: ExportOptions = {}): Blob {
  // Kit tracks share the General MIDI percussion channel; the others get their own channels.
  const channels: Record<TrackId, number> = {drums: 9, bass: 1, keys: 2, lead: 3, pad: 4, perc: 5};
  const kitChannel = (id: TrackId) => isKit(groove.tracks[id]) ? 9 : channels[id];
  const master: Event[] = [{tick: 0, bytes: [255, 88, 4, 4, 2, 24, 8]}];
  const tracks = Object.fromEntries(TRACK_IDS.map(id => {
    const name = Array.from(new TextEncoder().encode(groove.tracks[id].name));
    const events: Event[] = [{tick: 0, bytes: [255, 3, ...vlq(name.length), ...name]}];
    if (kitChannel(id) !== 9) events.push({tick: 0, bytes: [192 | kitChannel(id), programs[id]]});
    return [id, events];
  })) as Record<TrackId, Event[]>;
  const pending = new Map<number, Event>();
  const list = buildParts(groove, options);
  let mapEnd = 0;
  const tempoMap = list.map(part => {
    mapEnd += part.bars * 4 * ppq;
    return {end: mapEnd, ticksPerSecond: part.bpm / 60 * ppq};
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
  for (const [section, part] of list.entries()) {
    const tempo = Math.round(60000000 / part.bpm), g = part.grooves[0]!;
    master.push({tick: first, bytes: [255, 81, 3, tempo >>> 16, tempo >>> 8 & 255, tempo & 255]});
    for (const id of TRACK_IDS) {
      const tr = g.tracks[id], cc = 176 | kitChannel(id);
      tracks[id].push({tick: first, bytes: [cc, 7, Math.round(clamp(tr.volume, 0, 1) * 127)]}, {tick: first, bytes: [cc, 10, Math.round((clamp(tr.pan, -1, 1) + 1) * 63.5)]});
    }
    const steps = partSteps(part);
    for (let i = 0; i < steps; i++) {
      const tick = first + Math.round(ppq / 4 * (i + (i % 2) * clamp(g.swing, 0, .75) * .5));
      scanPart(part, i, (track, n, vel, gate, drum) => {
        const ch = kitChannel(track.id), key = drum ? drumNotes[drum] : clamp(Math.round(n), 0, 127), events = tracks[track.id];
        const prior = pending.get(ch * 128 + key);
        if (prior && prior.tick > tick) prior.tick = tick;
        const end = {tick: drum ? tick + 60 : gateEnd(tick, gate, section), bytes: [128 | ch, key, 0]};
        events.push({tick, bytes: [144 | ch, key, Math.max(1, Math.round(clamp(vel, 0, 1) * 127))]}, end);
        pending.set(ch * 128 + key, end);
      });
    }
    first += part.bars * 4 * ppq;
  }
  return new Blob([new Uint8Array([77,84,104,100,0,0,0,6,0,1,0,7,1,224]), chunk(master, first), ...TRACK_IDS.map(id => chunk(tracks[id], first))], {type: 'audio/midi'});
}
