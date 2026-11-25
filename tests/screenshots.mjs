// Captures the instrument at 1920x1080 and 390x844 into media/ with a song loaded and playing.
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
const media = resolve(import.meta.dir, "../media");
await mkdir(media, { recursive: true });
const port = 4400 + Math.floor(Math.random() * 100);
const server = Bun.spawn([process.execPath, resolve(import.meta.dir, "../scripts/serve.ts")], { env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) }, stdout: "ignore", stderr: "inherit" });
for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch { /* starting */ } await Bun.sleep(100); }
const browser = await chromium.launch({ channel: "chromium", args: ["--autoplay-policy=no-user-gesture-required", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
for (const [name, width, height] of [["desktop", 1920, 1080], ["mobile", 390, 844]]) {
  const page = await (await browser.newContext({ viewport: { width, height }, serviceWorkers: "block", deviceScaleFactor: 1 })).newPage();
  await page.goto(`http://127.0.0.1:${port}/?qa=1`);
  await page.waitForFunction(() => window.__pulse && document.querySelector("#instrument option"), null, { timeout: 60000 });
  await page.evaluate(() => { window.__pulse.actions.loadSong("kanda-rain"); window.__pulse.actions.selectSection(2); window.__pulse.actions.focusTrack("drums"); });
  await page.evaluate(() => window.__pulse.actions.togglePlay());
  await page.waitForFunction(() => window.__pulse.getState().playing, null, { polling: 50 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: resolve(media, `pulsesketch-${name}.png`), fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(name, "horizontal overflow px:", overflow);
}
await browser.close(); server.kill();
