import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const media = resolve(import.meta.dir, "../media");
await mkdir(media, { recursive: true });
let server, browser;
try {
  let address = process.env.PULSE_TEST_URL || process.env.PULSE_QA_URL;
  if (!address) {
    server = Bun.spawn(
      [process.execPath, resolve(import.meta.dir, "../scripts/serve.ts")],
      {
        cwd: resolve(import.meta.dir, ".."),
        env: { ...process.env, HOST: "127.0.0.1", PORT: "0" },
        stdout: "pipe",
        stderr: "inherit",
      },
    );
    const reader = server.stdout.getReader();
    const decoder = new TextDecoder();
    let log = "",
      timeout;
    try {
      await Promise.race([
        (async () => {
          while (!address) {
            const { done, value } = await reader.read();
            if (done)
              throw new Error(
                "Local QA server exited before announcing its URL. Run bun run build to inspect build errors.",
              );
            log += decoder.decode(value, { stream: true });
            address = log.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
          }
        })(),
        new Promise((_, reject) => {
          timeout = setTimeout(
            () =>
              reject(
                new Error("Local QA server did not start within 60 seconds."),
              ),
            60000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timeout);
      reader.releaseLock();
    }
  }
  const base = new URL(address);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))
    throw Error("Use a local QA server.");
  const health = await fetch(new URL("/health", base), {
    signal: AbortSignal.timeout(5000),
  });
  if (!health.ok || (await health.json()).instrument !== "PulseSketch")
    throw Error("The QA URL must serve the PulseSketch app.");
  const testUrl = new URL("/?qa=1", base);
  browser = await chromium.launch({
    executablePath: process.env.PULSE_CHROMIUM_EXECUTABLE || undefined,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const errors = [],
    external = [];
  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    serviceWorkers: "block",
  });
  const page = await ctx.newPage();
  const report = {
    browser: browser.version(),
    consoleErrors: errors,
    externalRequests: external,
  };
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await ctx.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      ["http:", "https:"].includes(url.protocol) &&
      url.origin !== base.origin
    ) {
      external.push(url.origin);
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    const stats = (window.__measure = { frameMs: [], draws: 0 });
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      raf((time) => {
        const start = performance.now();
        try {
          return cb(time);
        } finally {
          if (stats.frameMs.length < 2000)
            stats.frameMs.push(performance.now() - start);
        }
      });
    for (const key of ["stroke", "fillRect"]) {
      const original = CanvasRenderingContext2D.prototype[key];
      CanvasRenderingContext2D.prototype[key] = function (...args) {
        stats.draws++;
        return original.apply(this, args);
      };
    }
  });
  const state = () => page.evaluate(() => window.__pulse.getState());
  const click = (action) =>
    page.locator('[data-action="' + action + '"]').click();
  async function waitState(pred, arg) {
    await page.waitForFunction(pred, arg);
  }
  async function layout(name, width, height) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    );
    const bounds = await page.evaluate(() => ({
      w: innerWidth,
      scroll: document.documentElement.scrollWidth,
      h: document.documentElement.scrollHeight,
    }));
    assert(
      bounds.scroll <= width,
      name + " overflow " + JSON.stringify(bounds),
    );
    await page.screenshot({ path: resolve(media, name + ".png") });
    return bounds;
  }
  await page.goto(testUrl.href);
  await waitState(
    () => window.__pulse && document.querySelectorAll(".pad").length === 64,
  );
  report.desktop = await layout("desktop", 1920, 1080);
  report.mobile = await layout("mobile", 390, 844);
  await page.setViewportSize({ width: 1920, height: 1080 });
  assert.equal(await page.locator("input[type=range]").count(), 0);
  const stepButton = page.getByRole("button", {
    name: "Lead synth step 1",
    exact: true,
  });
  const before = await stepButton.getAttribute("aria-pressed");
  await stepButton.click();
  assert.notEqual(await stepButton.getAttribute("aria-pressed"), before);
  await click("undo");
  assert.equal(await stepButton.getAttribute("aria-pressed"), before);
  const knob = page.getByRole("slider", { name: "Cutoff", exact: true });
  const startCutoff = (await state()).groove.tracks.synth.patch.cutoff,
    box = await knob.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 20, { steps: 8 });
  await page.mouse.up();
  assert((await state()).groove.tracks.synth.patch.cutoff > startCutoff);
  await page.locator("h1").click();
  await page.keyboard.press("2");
  assert.equal((await state()).focusedTrack, "bass");
  await page.keyboard.down("z");
  assert.equal(await page.locator(".piano .pressed").count(), 1);
  await page.keyboard.up("z");
  await page.keyboard.press("Space");
  await waitState(
    () =>
      window.__pulse.getState().playing && window.__pulse.getState().step > 0,
  );
  report.live = await page.evaluate(async () => {
    const analyser = window.__pulse.actions.getAnalyser(),
      buf = new Uint8Array(analyser.fftSize);
    let peak = 0;
    for (let i = 0; i < 12; i++) {
      analyser.getByteTimeDomainData(buf);
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      await new Promise((r) => setTimeout(r, 25));
    }
    return { analyserPeak: peak, audioContext: analyser.context.state };
  });
  assert(
    report.live.analyserPeak > 1 && report.live.audioContext === "running",
  );
  await click("fft");
  await click("airplane");
  await ctx.setOffline(true);
  const previous = await state();
  await page.locator("#mutation").selectOption("bass");
  await click("mutate");
  await waitState(() => !window.__pulse.getState().ai.busy);
  const mutated = await state();
  assert.equal(mutated.ai.provider, "local");
  assert.equal(mutated.playing, true);
  assert.notDeepEqual(mutated.groove.tracks.bass, previous.groove.tracks.bass);
  for (const tr of Object.values(mutated.groove.tracks)) {
    assert.equal(tr.steps.length, 16);
    assert(tr.length >= 1 && tr.length <= 16);
    for (const s of tr.steps)
      assert(
        s.probability >= 0 &&
          s.probability <= 1 &&
          s.velocity >= 0 &&
          s.velocity <= 1 &&
          s.note >= 0 &&
          s.note <= 127,
      );
  }
  await waitState((s) => window.__pulse.getState().step !== s, mutated.step);
  report.offline = {
    provider: mutated.ai.provider,
    latencyMs: mutated.ai.latencyMs,
    playing: mutated.playing,
  };
  await ctx.setOffline(false);
  await click("play");
  await click("scope");
  for (const format of ["mid", "wav", "json"]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      click("export-" + format),
    ]);
    assert(!(await download.failure()));
    const file = await readFile(await download.path());
    if (format === "mid") {
      assert.equal(file.toString("ascii", 0, 4), "MThd");
      assert(file.includes(Buffer.from("MTrk")));
      report.midiBytes = file.length;
    }
    if (format === "json")
      assert.equal(JSON.parse(file).groove.tracks.synth.steps.length, 16);
    if (format === "wav") {
      assert.equal(file.toString("ascii", 0, 4), "RIFF");
      assert.equal(file.toString("ascii", 8, 12), "WAVE");
      assert.equal(file.readUInt16LE(20), 1);
      assert.equal(file.readUInt16LE(34), 16);
      let off = 12;
      while (
        off + 8 <= file.length &&
        file.toString("ascii", off, off + 4) !== "data"
      )
        off +=
          8 + file.readUInt32LE(off + 4) + (file.readUInt32LE(off + 4) % 2);
      const bytes = file.readUInt32LE(off + 4);
      assert(bytes > 44100 && off + 8 + bytes <= file.length);
      let peak = 0,
        squares = 0;
      for (let p = off + 8; p < off + 8 + bytes; p += 2) {
        const v = file.readInt16LE(p) / 32768;
        peak = Math.max(peak, Math.abs(v));
        squares += v * v;
      }
      report.wav = {
        bytes: file.length,
        sampleRate: file.readUInt32LE(24),
        channels: file.readUInt16LE(22),
        peak,
        rms: Math.sqrt(squares / (bytes / 2)),
      };
      assert(report.wav.rms > 0.001 && peak > 0.01);
    }
  }
  await click("airplane");
  await page.locator("#mode").selectOption("only_in_cloud");
  await click("arrange");
  await waitState(
    () => window.__pulse.getState().arrangement?.sections.length >= 3,
  );
  const arranged = await state();
  assert.equal(arranged.ai.provider, "local");
  report.arrangement = {
    provider: arranged.ai.provider,
    sections: arranged.arrangement.sections.map((s) => s.name),
  };
  await click("song");
  await waitState(
    () =>
      window.__pulse.getState().songPlaying &&
      window.__pulse.getState().playing,
  );
  await click("critique");
  await waitState(() => !window.__pulse.getState().ai.busy);
  await click("play");
  report.metrics = await page.evaluate(() => window.__pulse.getMetrics());
  report.visual = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2"),
      ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const arr = [...window.__measure.frameMs].sort((a, b) => a - b);
    return {
      backend: "Canvas 2D",
      webglRenderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
      drawCalls: window.__measure.draws,
      frames: arr.length,
      rafCallbackCpuP95Ms:
        arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.95))],
    };
  });
  assert(report.visual.drawCalls > 0 && report.visual.frames > 0);
  // A fresh context must boot the cached application shell with networking disabled.
  // The normal entry point installs the worker, while the QA entry point exposes state.
  const cold = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  try {
    const app = await cold.newPage();
    app.on("pageerror", (e) => errors.push(String(e)));
    app.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await app.goto(base.href);
    await app.waitForFunction(
      () => navigator.serviceWorker?.controller?.state === "activated",
    );
    await cold.setOffline(true);
    await app.goto(testUrl.href);
    await app.waitForFunction(
      () => window.__pulse && document.querySelectorAll(".pad").length === 64,
    );
    await app.locator('[data-action="airplane"]').click();
    const oldSeed = await app.evaluate(
      () => window.__pulse.getState().groove.seed,
    );
    await app.locator('[data-action="mutate"]').click();
    await app.waitForFunction(
      (seed) =>
        !window.__pulse.getState().ai.busy &&
        window.__pulse.getState().groove.seed !== seed,
      oldSeed,
    );
    report.coldOffline = await app.evaluate(() => ({
      online: navigator.onLine,
      provider: window.__pulse.getState().ai.provider,
      cached: !!navigator.serviceWorker.controller,
    }));
    assert.deepEqual(report.coldOffline, {
      online: false,
      provider: "local",
      cached: true,
    });
  } finally {
    await cold.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await writeFile(
    resolve(media, "verification.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  try {
    await browser?.close();
  } finally {
    if (server) {
      server.kill();
      await server.exited;
    }
  }
}
