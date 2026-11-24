import {describe, expect, test} from 'bun:test';
import {type Groove, type Track, TRACK_IDS} from '../types';
import {renderMidi} from './exports';
import {scanStep, stepLength} from './pattern';

function fixture(bpm: number): Groove {
  const tracks = Object.fromEntries(TRACK_IDS.map(id => [id, {
    id, name: id, length: 3, volume: .7, pan: 0, muted: false, solo: false,
    steps: Array.from({length: 16}, (_,i) => ({active: true, velocity: .75, probability: 1, note: 60 + i, gate: .4, drums: ['kick']})),
    patch: {oscillator: 'sawtooth', cutoff: 1800, resonance: 1, attack: .02, decay: .12, sustain: .65, release: .22, drive: .2, detune: 5, chorus: .3, fmAmount: .4}
  }])) as Record<string, Track>;
  return {id: 'fixture', name: 'Fixture', bpm, swing: .5, key: 'F', scale: 'minor', seed: 12, tracks: tracks as Groove['tracks']};
}
type MidiEvent = {tick: number; status: number; data: number[]};
function readTracks(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset), decoder = new TextDecoder();
  expect(decoder.decode(data.subarray(0, 4))).toBe('MThd');
  expect(view.getUint16(8)).toBe(1);
  expect(view.getUint16(12)).toBe(480);
  let cursor = 14;
  const tracks: MidiEvent[][] = [];
  function variable() {
    let value = 0, byte: number;
    do {byte = data[cursor++]!; value = value * 128 + (byte & 127);} while (byte >= 128);
    return value;
  }
  while (cursor < data.length) {
    expect(decoder.decode(data.subarray(cursor, cursor + 4))).toBe('MTrk');
    const end = cursor + 8 + view.getUint32(cursor + 4);
    cursor += 8;
    let tick = 0;
    const events: MidiEvent[] = [];
    while (cursor < end) {
      tick += variable();
      const status = data[cursor++]!;
      const subtype = status === 255 ? data[cursor++] : undefined;
      const count = status === 255 ? variable() : (status & 240) === 192 ? 1 : 2;
      const payload = Array.from(data.subarray(cursor, cursor + count));
      events.push({tick, status, data: subtype === undefined ? payload : [subtype, ...payload]});
      cursor += count;
    }
    expect(cursor).toBe(end);
    expect(events.at(-1)?.data).toEqual([47]);
    tracks.push(events);
  }
  return tracks;
}
describe('musical time', () => {
  test('probability is reproducible, independent per track and obeys mute/solo', () => {
    const g = fixture(128);
    g.tracks.bass.solo = true;
    g.tracks.bass.steps.forEach(step => step.probability = .5);
    function notes() {
      const out: number[] = [];
      for (let i = 0; i < 160; i++) scanStep(g, i, (tr, note) => {
        expect(tr.id).toBe('bass');
        expect(note).toBe(60 + i % 3);
        out.push(i);
      });
      return out;
    }
    const a = notes(); expect(a.length).toBeGreaterThan(50); expect(a.length).toBeLessThan(115);
    expect(notes()).toEqual(a); g.seed++; expect(notes()).not.toEqual(a);
    g.tracks.bass.muted = true; expect(notes()).toEqual([]);
  });
  test('MIDI preserves the duration of a held note across a tempo boundary', async () => {
    const first = fixture(120), next = fixture(90);
    first.tracks.synth.steps[0]!.gate = 4;
    next.tracks.synth.muted = true;
    const sections = [first, next].map(groove => ({groove, bars: 1, energy: .5, name: '', description: ''}));
    const midi = renderMidi(first, {arrangement: {title: '', source: 'local', notes: [], sections}});
    const tracks = readTracks(new Uint8Array(await midi.arrayBuffer()));
    const lastOff = tracks[1]!.filter(e => e.status === 128 && e.data[0] === 60).at(-1);
    expect(lastOff?.tick).toBe(2213);
  });
  test('the swung pair lasts one eighth note', () => {
    const g = fixture(120);
    expect(stepLength(g, 0)).toBe(.15625);
    expect(stepLength(g, 0) + stepLength(g, 1)).toBe(.25);
  });
  test('type 1 MIDI preserves swing, GM drum mapping and section tempo changes', async () => {
    const g = fixture(120), second = fixture(90);
    const blob = renderMidi(g, {arrangement: {title: '', source: 'local', notes: [], sections: [g,second].map(groove => ({groove, bars: 1, energy: .5, name: '', description: ''}))}});
    const tracks = readTracks(new Uint8Array(await blob.arrayBuffer()));
    expect(tracks).toHaveLength(5);
    const tempos = tracks[0]!.filter(e => e.data[0] === 81);
    expect(tempos).toEqual([{tick: 0, status: 255, data: [81, 7, 161, 32]}, {tick: 1920, status: 255, data: [81, 10, 44, 43]}]);
    expect(tracks[3]!.filter(e => e.status === 153).slice(0, 3).map(e => [e.tick, e.data[0]])).toEqual([[0,36],[150,36],[240,36]]);
    expect(tracks[1]!.filter(e => e.status === 144 && e.tick === 1920)[0]?.data[0]).toBe(60);
    expect(tracks[4]!.at(-1)?.tick).toBe(3840);
  });
});
