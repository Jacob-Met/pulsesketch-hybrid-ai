// Measures an exported song: per section loudness, band shares, side/mid, clicks, and writes a spectrogram.
// Usage: bun tests/analyze-wav.mjs <out-dir> <song-id> [song-id ...]   (needs <id>.wav and <id>.song.json from sound-proof.mjs)
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
const dir = resolve(process.argv[2]);
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const u = i + k, v = u + len / 2, tr = re[v] * cr - im[v] * ci, ti = re[v] * ci + im[v] * cr; re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
  }
}
function decode(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let p = 12, rate = 48000, bits = 24, data = 0, size = 0;
  while (p < buf.length - 8) { const tag = String.fromCharCode(...buf.subarray(p, p + 4)), n = v.getUint32(p + 4, true); if (tag === "fmt ") { rate = v.getUint32(p + 12, true); bits = v.getUint16(p + 22, true); } if (tag === "data") { data = p + 8; size = n; break; } p += 8 + n + (n & 1); }
  const frames = Math.floor(size / (bits / 8) / 2), l = new Float32Array(frames), r = new Float32Array(frames), bytes = bits / 8;
  for (let i = 0; i < frames; i++) for (let c = 0; c < 2; c++) {
    const o = data + (i * 2 + c) * bytes; let x = bytes === 3 ? (v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getInt8(o + 2) << 16)) / 8388608 : v.getInt16(o, true) / 32768;
    (c ? r : l)[i] = x;
  }
  return { rate, l, r };
}
const EDGES = [20, 60, 250, 2000, 6000, 20000];
function bands(l, r, a, b, rate) {
  const N = 4096, win = new Float32Array(N).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N)), e = new Float64Array(5);
  for (let s = a; s + N <= b; s += 8192) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = (l[s + i] + r[s + i]) * .5 * win[i];
    fft(re, im);
    for (let k = 1; k < N / 2; k++) { const f = k * rate / N; for (let q = 0; q < 5; q++) if (f >= EDGES[q] && f < EDGES[q + 1]) e[q] += re[k] ** 2 + im[k] ** 2; }
  }
  const t = e.reduce((x, y) => x + y, 0) || 1;
  return [...e].map((x) => Math.round(x / t * 100));
}
const db = (x) => Math.round(20 * Math.log10(Math.max(x, 1e-9)) * 10) / 10;
for (const id of process.argv.slice(3)) {
  const { rate, l, r } = decode(new Uint8Array(await readFile(resolve(dir, id + ".wav"))));
  const song = JSON.parse(await readFile(resolve(dir, id + ".song.json"), "utf8"));
  const proof = JSON.parse(await readFile(resolve(dir, "proof.json"), "utf8")).songs[id];
  const bar = 240 / song.bpm;
  console.log(`\n${id}: ${(l.length / rate).toFixed(1)} s at ${rate} Hz, ${song.bpm} BPM`);
  let nan = 0, clicks = 0, peak = 0;
  for (let i = 0; i < l.length; i++) { if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) nan++; peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])); if (i && Math.abs(l[i] - l[i - 1]) > .35) clicks++; }
  console.log(`  NaN ${nan}, sample peak ${db(peak)} dBFS, jumps >0.35 per sample: ${clicks}`);
  let at = 0;
  for (const sec of proof.sections.split(" ")) {
    const [name, bars] = sec.split(":"), a = Math.round(at * rate), b = Math.min(l.length, Math.round((at + Number(bars) * bar) * rate));
    let sm = 0, sd = 0, m2 = 0;
    for (let i = a; i < b; i++) { const m = (l[i] + r[i]) / 2, s = (l[i] - r[i]) / 2; m2 += m * m; sd += s * s; sm += (l[i] * l[i] + r[i] * r[i]) / 2; }
    const n = Math.max(1, b - a);
    console.log(`  ${name.padEnd(7)} rms ${String(db(Math.sqrt(sm / n))).padStart(6)} dB  side/mid ${(Math.sqrt(sd / n) / Math.sqrt(m2 / n || 1)).toFixed(2)}  bands% [20-60 60-250 250-2k 2k-6k 6k-20k] ${bands(l, r, a, b, rate).join(" ")}`);
    at += Number(bars) * bar;
  }
  const png = resolve(dir, id + ".png");
  Bun.spawnSync(["ffmpeg", "-y", "-v", "error", "-i", resolve(dir, id + ".wav"), "-lavfi", "showspectrumpic=s=1800x600:legend=1:scale=log:fscale=log:start=40:stop=20000", png]);
  console.log("  spectrogram", png);
}
