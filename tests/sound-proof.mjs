// Plays each built-in song in headless Chromium and exports its WAV through the Hamon engine.
// Usage: bun tests/sound-proof.mjs [out-dir] [song-id ...]   (starts its own server unless PULSE_TEST_URL is set)
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const out = resolve(process.argv[2] ?? "/tmp/pulse-proof");
const only = process.argv.slice(3);
await mkdir(out, { recursive: true });
let server;
let address = process.env.PULSE_TEST_URL;
if (!address) {
  const port = 4190 + Math.floor(Math.random() * 100);
  server = Bun.spawn([process.execPath, resolve(import.meta.dir, "../scripts/serve.ts")], { env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) }, stdout: "ignore", stderr: "inherit" });
  address = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(address + "health")).ok) break; } catch { /* starting */ } await Bun.sleep(100); }
}
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, serviceWorkers: "block" })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.goto(address + "?qa=1");
console.log("loaded", address);
await page.waitForFunction(() => window.__pulse && document.querySelector("#instrument option"), null, { timeout: 60000 });
console.log("ready");
const results = { errors, songs: {} };
const songs = await page.evaluate(() => window.__pulse.actions.songs().map((s) => s.id));
async function metrics() { return page.evaluate(() => window.__pulse.getMetrics()); }
for (const id of songs.filter((s) => !only.length || only.includes(s))) {
  const row = {};
  await page.evaluate((i) => window.__pulse.actions.loadSong(i), id);
  const sections = await page.evaluate(() => window.__pulse.getState().arrangement.sections.map((s) => s.name + ":" + s.bars));
  row.sections = sections.join(" ");
  // Cold start: press Play song right after loading, before the background cache is warm.
  const before = await metrics();
  const t0 = Date.now();
  await page.evaluate(() => window.__pulse.actions.playSong());
  await page.waitForFunction(() => window.__pulse.getState().playing && window.__pulse.getMetrics().scheduledSteps > 0, null, { timeout: 30000, polling: 50 });
  row.msToFirstSound = Date.now() - t0;
  await page.waitForTimeout(Number(process.env.PLAY_MS ?? 12000));
  const m = await metrics();
  row.late = m.lateSteps - before.lateSteps; row.scheduled = m.scheduledSteps - before.scheduledSteps; row.missedNotes = m.missedNotes - before.missedNotes;
  row.startGateMs = m.startGateMs; row.cacheReadyMs = m.cacheReadyMs; row.cached = m.cached; row.pending = m.pendingRenders; row.peakVoices = m.peakVoices;
  row.avgRenderMs = Math.round(m.renderMs / Math.max(1, m.rendered) * 10) / 10;
  await page.evaluate(() => window.__pulse.actions.togglePlay());
  await page.waitForTimeout(300);
  // WAV export of the whole arrangement.
  const e0 = Date.now();
  const base64 = await page.evaluate(async () => {
    const s = window.__pulse.getState();
    const blob = await window.__pulse.renderWav(s.groove, { arrangement: s.arrangement });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(bin);
  });
  row.exportMs = Date.now() - e0;
  await writeFile(resolve(out, id + ".wav"), Buffer.from(base64, "base64"));
  const json = await page.evaluate(() => { const s = window.__pulse.getState(); return window.__pulse.songJson(s.groove, s.arrangement); });
  await writeFile(resolve(out, id + ".song.json"), json);
  row.report = await page.evaluate((j) => window.__pulse.report(j), json);
  results.songs[id] = row;
  console.log(id, JSON.stringify(row));
}
await writeFile(resolve(out, "proof.json"), JSON.stringify(results, null, 2));
console.log("console errors:", errors.length ? errors : "none");
await browser.close();
server?.kill();
