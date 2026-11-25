import "./styles.css";
import type {
  AppState,
  UIActions,
  TrackId,
  MutationKind,
  InferenceMode,
} from "../types";
import { HITS, TRACK_IDS } from "../types";
import { choices, isKit, spec, type ParamSpec } from "../audio/catalog";

const names = ["Drums", "Bass", "Keys", "Lead", "Pad", "Perc / FX"];
const colors = ["#75c9b3", "#d9ed70", "#e7b25c", "#ff845a", "#91adea", "#c79be0"];
const voiceIcons = [
  "M2 15V9M7 15V4M12 15V7M17 15V2",
  "M1 10C4 1 7 1 10 10S16 19 20 10",
  "M2 16V8M6 16V6M10 16V8M14 16V6M18 16V8",
  "M1 14L7 4V14L13 4V14L19 4",
  "M1 12Q6 3 11 12T21 12M1 8Q6 -1 11 8T21 8",
  "M3 15A6 6 0 0 1 15 15M6 15A3 3 0 0 1 12 15M10 3V6M4 6L6 8M16 6L14 8",
];
/** One turnable control: an instrument parameter, a mix send, or the global swing. */
interface Knob { key: string; name: string; min: number; max: number; log: boolean; read(): number; write(v: number): void; text(v: number): string; }
const unitText = (p: ParamSpec, v: number) =>
  p.unit === "Hz" ? (v >= 1000 ? (v / 1000).toFixed(1) + "k" : Math.round(v) + " Hz")
  : p.unit === "s" ? (v >= 1 ? v.toFixed(2) + " s" : Math.round(v * 1000) + " ms")
  : p.unit === "ms" ? Math.round(v) + " ms"
  : p.unit === "st" ? (v > 0 ? "+" : "") + v.toFixed(1) + " st"
  : p.unit === "cents" ? Math.round(v) + " ¢"
  : p.unit === "x" ? v.toFixed(2) + "×"
  : p.max - p.min <= 2 ? Math.round(((v - p.min) / (p.max - p.min)) * 100) + "%" : v.toFixed(1);
const glyph = (path: string) =>
  '<svg viewBox="0 0 22 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
  path +
  '"/></svg>';
const marks = {
  undo: "M8 5L3 9L8 13M4 9H13Q19 9 18 15",
  plane: "M2 11L9 8L17 2L19 3L15 10L20 14L19 16L13 14L9 18L7 17L8 12L2 13Z",
  play: "M7 3L18 10L7 17Z",
  stop: "M5 4H17V16H5Z",
};
const pianoKeys = [
  "Z",
  "S",
  "X",
  "D",
  "C",
  "V",
  "G",
  "B",
  "H",
  "N",
  "J",
  "M",
  "Q",
  "@",
  "W",
  "#",
  "E",
  "R",
  "5",
  "T",
  "6",
  "Y",
  "7",
  "U",
  "I",
  "9",
  "O",
  "0",
  "P",
];
const pitch = (n: number) =>
  ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"][n % 12] +
  (Math.floor(n / 12) - 1);
const normalize = (v: number, min: number, max: number, log: boolean) =>
  Math.max(
    0,
    Math.min(
      1,
      log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min),
    ),
  );
export function mountUI(
  root: HTMLElement,
  initial: AppState,
  actions: UIActions,
) {
  let state = initial;
  const controller = new AbortController();
  const opt = { signal: controller.signal };
  const button = (id: string, name: string, extra = "") =>
    '<button type="button" data-action="' +
    id +
    '" ' +
    extra +
    ">" +
    name +
    "</button>";
  const section = (label: string, extra: string) =>
    '<div class="section-title"><h2>' + label + "</h2>" + extra + "</div>";
  root.innerHTML = `
  <div class="instrument">
    <header class="mast"><div class="brand"><span class="logo" aria-hidden="true"><i></i><i></i><i></i><i></i></span>PulseSketch<span class="brand-dot">.</span></div>
      <div class="mast-sub">Hybrid groove instrument</div><div class="mast-end"><span class="led"></span><span id="online-label"></span></div></header>
    <div class="session"><div><div class="eyebrow"><i></i> CURRENT SESSION</div><h1 id="groove-name"></h1></div>
      <div class="transport">${button("play", glyph(marks.play) + "<b>Play</b>", 'class="play" aria-keyshortcuts="Space"')}<div class="tempo"><label for="bpm">TEMPO</label><div><input type="number" min="60" max="180" id="bpm" aria-label="Tempo in BPM"><span>BPM</span></div></div><div class="tonal"><small>TONALITY</small><strong id="tonality"></strong></div></div></div>
    <div class="upper"><section class="panel monitor">${section("Signal monitor", '<div class="seg">' + button("scope", "Scope") + button("fft", "FFT") + "</div>")}
      <div class="screen"><div class="screen-top"><span>● <b id="signal-mode"></b></span><span id="signal-source"></span></div><canvas aria-label="Audio signal display"></canvas><div class="screen-foot"><span id="scope-readout"></span><span id="monitor-bars"></span></div></div></section>
    <section class="panel patch">${section("Patch controls", '<span class="track-tag" id="patch-track"></span>')}
      <div class="inst-row"><label class="field"><span>Instrument</span><select id="instrument" aria-label="Instrument for the selected track"></select></label><label class="field" id="pen-field" hidden><span>Place hit</span><select id="pen" aria-label="Drum hit placed by the pads"></select></label></div>
      <div class="knobs" id="knobs"></div></section></div>
    <section class="panel sequence">${section("Step sequencer", '<span class="sequence-head"><i class="indicator"></i> <b id="counter"></b> / 16</span>')}
    <div class="matrix"><div class="matrix-legend"><span>TRACK</span><div class="ticks">${Array.from({ length: 16 }, (_, i) => "<span>" + String(i + 1).padStart(2, "0") + "</span>").join("")}</div></div>
    ${TRACK_IDS.map((id, t) => `<div class="matrix-row" data-track="${id}" style="--voice:${colors[t]}"><div class="track-settings">${button("focus-" + id, '<span class="voice-icon">' + glyph(voiceIcons[t]) + "</span><b>" + names[t] + "</b>", 'aria-label="Focus ' + names[t] + '"')}${button("mute-" + id, "M", 'aria-label="Mute ' + names[t] + '" class="mute"')}</div><div class="pads">${Array.from({ length: 16 }, (_, i) => '<button aria-label="' + names[t] + " step " + (i + 1) + '" class="pad" data-step="' + i + '"><i></i></button>').join("")}</div></div>`).join("")}</div>
    <div class="seq-foot"><span class="legend-lit"></span> Enabled <span class="legend-dim"></span> Rest <span class="seq-help">Select a track to edit its patch</span><div class="step-length"><label for="volume">Level</label> <input id="volume" type="number" min="0" max="100" aria-label="Track volume percent"> % ${button("solo", "Solo", 'aria-label="Solo focused track"')} <label for="steps">Loop length</label> <input id="steps" type="number" min="1" max="16"></div></div></section>
    <div class="lower"><section class="panel ai-panel">${section("Mutation engine", '<button data-action="airplane" class="flight">' + glyph(marks.plane) + " Airplane mode</button>")}
      <label class="prompt-label" for="prompt">Musical direction</label><div class="prompt-row"><input id="prompt" maxlength="450" placeholder="Make the bassline darker and more syncopated…"><select id="mutation" aria-label="Mutation target"><option value="variation">Variation</option><option value="bass">Bassline</option><option value="drums">Drums</option><option value="chords">Chords</option><option value="patch">Patch</option></select>${button("mutate", "Mutate ↗", 'class="accent"')}</div><div class="ai-foot"><select aria-label="Inference mode" id="mode"><option value="prefer_on_device">Prefer device</option><option value="only_on_device">Device only</option><option value="only_in_cloud">Cloud only</option></select><output id="ai-status"></output></div></section>
    <section class="panel output-panel">${section("Arrangement & output", button("undo", glyph(marks.undo) + " Undo"))}<div class="file-actions songs"><label class="field"><span>Built-in song</span><select id="song" aria-label="Built-in song">${actions.songs().map((x) => '<option value="' + x.id + '">' + x.name + "</option>").join("")}</select></label>${button("load-song", "Load song")}</div><div class="file-actions">${button("arrange", "Arrange ↗")}${button("song", "Play song")}${button("critique", "Mix critique")}${button("save", "Save project")}</div><div class="file-actions exports"><span>EXPORT</span>${["wav", "mid", "json"].map((f) => button("export-" + f, "." + f)).join("")}</div><div id="sections"></div></section></div>
    <section class="panel keyboard">${section("Performance keys", '<span class="shortcut">Z–M / Q–P</span>')}<div class="piano">${pianoKeys.map((k, i) => '<button class="' + ([1, 3, 6, 8, 10].includes(i % 12) ? "black" : "white") + '" data-note="' + (48 + i) + '" aria-label="' + pitch(48 + i) + '"><span>' + k + "</span></button>").join("")}</div></section>
    <footer><span id="message" role="status"></span><span>PulseSketch / PS–04</span></footer>
  </div>`;
  const el = <T extends HTMLElement = HTMLElement>(s: string) =>
    root.querySelector<T>(s)!;
  const buttons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-action]"),
  );
  const lookup = new Map(buttons.map((b) => [b.dataset.action!, b]));
  const act = (name: string) => lookup.get(name)!;
  const volume = el<HTMLInputElement>("#volume"),
    bpm = el<HTMLInputElement>("#bpm"),
    steps = el<HTMLInputElement>("#steps"),
    mode = el<HTMLSelectElement>("#mode"),
    prompt = el<HTMLInputElement>("#prompt");
  const rows = TRACK_IDS.map((id) => el('[data-track="' + id + '"]'));
  const pads = rows.map((row) =>
    Array.from(row.querySelectorAll<HTMLButtonElement>(".pad")),
  );
  const knobBox = el("#knobs"), instrumentSelect = el<HTMLSelectElement>("#instrument"), penSelect = el<HTMLSelectElement>("#pen"), penField = el("#pen-field"), songSelect = el<HTMLSelectElement>("#song");
  let knobs: HTMLButtonElement[] = [], descriptors: Knob[] = [], knobSignature = "";
  function describe(): Knob[] {
    const id = state.focusedTrack, track = state.groove.tracks[id], inst = spec(track.instrument);
    const list: Knob[] = (inst?.params ?? []).slice(0, 7).map((p) => ({
      key: "param:" + p.id, name: p.name, min: p.min, max: p.max, log: false,
      read: () => state.groove.tracks[state.focusedTrack].params[p.id] ?? p.default,
      write: (v) => actions.setParam(p.id, v), text: (v) => unitText(p, v),
    }));
    const send = (key: "reverb" | "delay" | "duck", name: string): Knob => ({
      key, name, min: 0, max: 1, log: false, read: () => state.groove.tracks[state.focusedTrack][key],
      write: (v) => actions.setSend(key, v), text: (v) => Math.round(v * 100) + "%",
    });
    list.push(send("reverb", "Reverb"), send("delay", "Delay"), send("duck", "Duck"));
    list.push({ key: "swing", name: "Swing", min: 0, max: 0.75, log: false, read: () => state.groove.swing, write: actions.setSwing, text: (v) => Math.round(v * 100) + "%" });
    return list;
  }
  function wire(knob: HTMLButtonElement, i: number) {
    let origin = 0, norm = 0;
    const g = () => descriptors[i]!;
    const current = () => normalize(g().read(), g().min, g().max, g().log);
    const write = (n: number) => {
      const d = g(), t = Math.min(1, Math.max(0, n));
      d.write(d.log ? d.min * Math.pow(d.max / d.min, t) : d.min + (d.max - d.min) * t);
    };
    knob.addEventListener("pointerdown", (e) => { knob.setPointerCapture(e.pointerId); origin = e.clientY; norm = current(); knob.focus(); }, opt);
    knob.addEventListener("pointermove", (e) => { if (knob.hasPointerCapture(e.pointerId)) write(norm + (origin - e.clientY) / 150); }, opt);
    knob.addEventListener("keydown", (e) => {
      if (["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        write(e.key === "Home" ? 0 : e.key === "End" ? 1 : current() + (["ArrowUp", "ArrowRight"].includes(e.key) ? 0.02 : -0.02));
      }
    }, opt);
  }
  /** Rebuild the dials only when the focused instrument's parameter list changes, so a drag in progress keeps its pointer capture. */
  function syncKnobs() {
    const track = state.groove.tracks[state.focusedTrack];
    const signature = state.focusedTrack + "|" + track.instrument + "|" + (spec(track.instrument)?.params.map((p) => p.id).join(",") ?? "");
    if (signature === knobSignature) return;
    knobSignature = signature;
    descriptors = describe();
    knobBox.innerHTML = descriptors.map((g, i) => '<div class="dial-unit"><button type="button" role="slider" data-knob="' + i + '" aria-label="' + g.name + '" aria-valuemin="' + g.min + '" aria-valuemax="' + g.max + '"><span class="dial"></span></button><b>' + g.name + "</b><output></output></div>").join("");
    knobs = Array.from(knobBox.querySelectorAll<HTMLButtonElement>("[data-knob]"));
    knobs.forEach(wire);
  }
  instrumentSelect.onchange = () => actions.setInstrument(state.focusedTrack, instrumentSelect.value);
  penSelect.innerHTML = HITS.map((h) => '<option value="' + h + '">' + h.replace("_", " ") + "</option>").join("");
  penSelect.onchange = () => actions.setPen(penSelect.value as (typeof HITS)[number]);
  volume.onchange = () =>
    actions.setVolume(
      state.focusedTrack,
      Math.max(0, Math.min(100, Number(volume.value))) / 100,
    );
  bpm.onchange = () =>
    actions.setBpm(Math.max(60, Math.min(180, Number(bpm.value) || 128)));
  steps.onchange = () =>
    actions.setLength(
      state.focusedTrack,
      Math.max(1, Math.min(16, Number(steps.value) || 16)),
    );
  mode.onchange = () => actions.setMode(mode.value as InferenceMode);
  const commands: Record<string, () => void> = {
    play: actions.togglePlay,
    solo: () => actions.toggleSolo(state.focusedTrack),
    scope: () => actions.setView("scope"),
    fft: () => actions.setView("fft"),
    airplane: () => actions.setAirplane(!state.airplane),
    mutate: () =>
      actions.mutate(
        el<HTMLSelectElement>("#mutation").value as MutationKind,
        prompt.value,
      ),
    arrange: () => actions.arrange(prompt.value),
    song: () => actions.playSong(),
    "load-song": () => actions.loadSong(songSelect.value),
    critique: actions.critique,
    save: actions.save,
    undo: actions.undo,
  };
  for (const id of TRACK_IDS) {
    commands["focus-" + id] = () => actions.focusTrack(id);
    commands["mute-" + id] = () => actions.toggleMute(id);
  }
  for (const f of ["wav", "mid", "json"] as const)
    commands["export-" + f] = () => actions.exportFile(f);
  root.addEventListener(
    "click",
    (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>("button");
      if (!b) return;
      if (b.dataset.action) commands[b.dataset.action]?.();
      else if (b.dataset.step !== undefined)
        actions.toggleStep(
          b.closest<HTMLElement>("[data-track]")!.dataset.track as TrackId,
          Number(b.dataset.step),
        );
      else if (b.dataset.section)
        actions.selectSection(Number(b.dataset.section));
    },
    opt,
  );
  const held = new Map<string, number>();
  const noteButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-note]"),
  );
  function on(id: string, n: number) {
    if (held.has(id)) return;
    const sounding = Array.from(held.values()).includes(n);
    held.set(id, n);
    if (!sounding) actions.noteOn(n);
    noteButtons[n - 48]?.classList.add("pressed");
  }
  function off(id: string) {
    const n = held.get(id);
    if (n === undefined) return;
    held.delete(id);
    if (!Array.from(held.values()).includes(n)) {
      actions.noteOff(n);
      noteButtons[n - 48]?.classList.remove("pressed");
    }
  }
  noteButtons.forEach((b) => {
    b.addEventListener(
      "pointerdown",
      (e) => {
        b.setPointerCapture(e.pointerId);
        on("ptr" + e.pointerId, Number(b.dataset.note));
      },
      opt,
    );
    b.addEventListener(
      "lostpointercapture",
      (e) => off("ptr" + e.pointerId),
      opt,
    );
  });
  window.addEventListener(
    "keydown",
    (e) => {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.repeat ||
        (e.target as Element)?.closest(
          "input,textarea,select,[contenteditable=true]",
        )
      )
        return;
      if (e.code === "Space" && (e.target as Element)?.closest("button"))
        return;
      if (e.code === "Space") {
        e.preventDefault();
        actions.togglePlay();
        return;
      }
      if (/^[1-6]$/.test(e.key)) {
        actions.focusTrack(TRACK_IDS[Number(e.key) - 1]);
        return;
      }
      const i = pianoKeys.indexOf(e.key.toUpperCase());
      if (i >= 0) on(e.code, i + 48);
    },
    opt,
  );
  window.addEventListener("keyup", (e) => off(e.code), opt);
  window.addEventListener(
    "blur",
    () => Array.from(held.keys()).forEach(off),
    opt,
  );
  let frame = 0,
    samples = new Uint8Array(0),
    freq = new Uint8Array(0),
    w = 0,
    h = 0;
  let previewDirty = true,
    lastLive = false;
  const canvas = el<HTMLCanvasElement>("canvas"),
    ctx = canvas.getContext("2d")!;
  const resize = new ResizeObserver(() => {
    previewDirty = true;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    const d = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
  });
  resize.observe(canvas);
  function draw() {
    frame = requestAnimationFrame(draw);
    if (!w || !h) return;
    const live = state.playing || held.size > 0;
    if (!live && !lastLive && !previewDirty) return;
    if (live !== lastLive || previewDirty) {
      sig.textContent = live
        ? "LIVE SIGNAL"
        : state.view === "scope"
          ? "PATTERN PREVIEW"
          : "INPUT IDLE";
      source.textContent = live
        ? "MASTER / OUT"
        : names[TRACK_IDS.indexOf(state.focusedTrack)].toUpperCase();
      bars.textContent = live ? "MONITORING" : "STANDBY";
    }
    lastLive = live;
    previewDirty = false;
    ctx.clearRect(0, 0, w, h);
    const analyser = live ? actions.getAnalyser() : null;
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = "#d4ec79";
    ctx.fillStyle = "#b8d56a";
    ctx.beginPath();
    if (analyser) {
      if (samples.length !== analyser.fftSize) {
        samples = new Uint8Array(analyser.fftSize);
        freq = new Uint8Array(analyser.frequencyBinCount);
      }
      if (state.view === "scope") {
        analyser.getByteTimeDomainData(samples);
        const len = Math.min(samples.length, 700);
        for (let i = 0; i < len; i++) {
          const x = (i * w) / (len - 1),
            y = h * (0.5 + (samples[i] - 128) / 160);
          if (!i) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else {
        analyser.getByteFrequencyData(freq);
        for (let i = 0; i < 64; i++) {
          const bin = Math.min(
            freq.length - 1,
            Math.floor(Math.pow(freq.length, i / 64)),
          );
          const mag = (h * freq[bin]) / 255;
          ctx.fillRect((i * w) / 64, h - mag, Math.max(1, w / 64 - 2), mag);
        }
      }
    } else if (state.view === "scope") {
      const track = state.groove.tracks[state.focusedTrack];
      for (let i = 0; i <= w; i += 2) {
        const phase = (i / w) * 16,
          idx = Math.min(15, Math.floor(phase)),
          step = track.steps[idx],
          frac = phase % 1;
        const amp =
          step.active && idx < track.length
            ? Math.exp(-frac * 4) * step.velocity
            : 0;
        const y =
          h *
          (0.5 +
            0.41 * amp * Math.sin(frac * Math.PI * (6 + (step.note % 12))));
        if (!i) ctx.moveTo(i, y);
        else ctx.lineTo(i, y);
      }
      ctx.stroke();
    } else {
      ctx.moveTo(0, h - 1);
      ctx.lineTo(w, h - 1);
      ctx.stroke();
    }
  }
  let previousArrangement: AppState["arrangement"] = null;
  const title = el("#groove-name"),
    key = el("#tonality"),
    source = el("#signal-source"),
    sig = el("#signal-mode"),
    readout = el("#scope-readout"),
    bars = el("#monitor-bars"),
    patch = el("#patch-track"),
    counter = el("#counter"),
    ai = el("#ai-status"),
    message = el("#message"),
    online = el("#online-label"),
    sections = el("#sections");
  const tick = (s: AppState) => {
    counter.textContent = String((s.playing ? s.step % 16 : 0) + 1).padStart(
      2,
      "0",
    );
    for (let t = 0; t < TRACK_IDS.length; t++) {
      const active = s.playing
        ? s.step % s.groove.tracks[TRACK_IDS[t]].length
        : -1;
      pads[t].forEach((p, i) => p.classList.toggle("current", i === active));
    }
  };
  // The transport updates a single mutable AppState. Track references and the small
  // set of scalar UI fields separately so a clock tick only advances the pads.
  let oldGroove: AppState["groove"] | undefined,
    oldArrangement: AppState["arrangement"] = null,
    oldSignature = "";
  function update(s: AppState) {
    state = s;
    tick(s);
    const signature = [
      s.focusedTrack,
      s.playing,
      s.songPlaying,
      s.activeSection,
      s.view,
      s.airplane,
      s.mode,
      s.ai.busy,
      s.ai.provider,
      s.ai.costLabel,
      s.ai.latencyMs,
      s.message,
      s.exporting,
      s.canUndo,
      s.sound.pending,
      s.sound.cached,
      s.sound.ready,
      s.pen,
    ].join("\0");
    if (
      oldGroove === s.groove &&
      oldArrangement === s.arrangement &&
      oldSignature === signature
    )
      return;
    previewDirty = true;
    oldGroove = s.groove;
    oldArrangement = s.arrangement;
    oldSignature = signature;
    const t = TRACK_IDS.indexOf(s.focusedTrack),
      track = s.groove.tracks[s.focusedTrack];
    title.textContent = s.groove.name;
    key.textContent = s.groove.key + " " + s.groove.scale;
    if (document.activeElement !== volume)
      volume.value = String(Math.round(track.volume * 100));
    act("solo").setAttribute("aria-pressed", String(track.solo));
    if (document.activeElement !== bpm) bpm.value = String(s.groove.bpm);
    if (document.activeElement !== steps) steps.value = String(track.length);
    act("play").innerHTML =
      glyph(s.playing ? marks.stop : marks.play) +
      "<b>" +
      (s.playing ? "Stop" : "Play") +
      "</b>";
    act("play").setAttribute("aria-pressed", String(s.playing));
    online.textContent = s.airplane ? "Airplane mode" : "Session ready";
    act("airplane").setAttribute("aria-pressed", String(s.airplane));
    mode.value = s.mode;
    readout.textContent =
      (s.view === "scope" ? "TIME DOMAIN" : "FREQUENCY DOMAIN") + " · " + s.sound.engine.toUpperCase() + (s.sound.pending > 0 ? " · RENDERING " + s.sound.pending : s.sound.ready ? " · " + s.sound.cached + " NOTES READY" : "");

    for (const v of ["scope", "fft"])
      act(v).setAttribute("aria-pressed", String(s.view === v));
    patch.textContent = names[t];
    patch.style.color = colors[t];
    rows.forEach((r, index) => {
      const id = TRACK_IDS[index],
        tr = s.groove.tracks[id];
      r.classList.toggle("focused", id === s.focusedTrack);
      r.classList.toggle("muted", tr.muted);
      act("mute-" + id).setAttribute("aria-pressed", String(tr.muted));
      act("focus-" + id).setAttribute(
        "aria-pressed",
        String(id === s.focusedTrack),
      );
      pads[index].forEach((p, i) => {
        p.disabled = i >= tr.length;
        p.setAttribute("aria-pressed", String(tr.steps[i].active));
        p.title = names[index] + " · " + (isKit(tr) ? (tr.steps[i].drums?.join(", ") || "rest") : pitch(tr.steps[i].note));
      });
    });
    syncKnobs();
    const options = choices(s.focusedTrack);
    const optionKey = options.map((o) => o.id).join(",");
    if (instrumentSelect.dataset.options !== s.focusedTrack + optionKey) {
      instrumentSelect.dataset.options = s.focusedTrack + optionKey;
      instrumentSelect.innerHTML = options.map((o) => '<option value="' + o.id + '">' + o.name + "</option>").join("");
    }
    instrumentSelect.value = track.instrument;
    penField.hidden = !isKit(track);
    penSelect.value = s.pen;
    if ([...songSelect.options].some((o) => o.value === s.groove.id)) songSelect.value = s.groove.id;
    knobs.forEach((k, i) => {
      const g = descriptors[i]!, v = g.read();
      k.style.setProperty("--angle", normalize(v, g.min, g.max, g.log) * 270 - 135 + "deg");
      k.setAttribute("aria-valuenow", String(v));
      k.setAttribute("aria-valuetext", g.text(v));
      k.parentElement!.querySelector("output")!.textContent = g.text(v);
    });
    ai.textContent = s.ai.busy
      ? "Processing…"
      : {
          local: "Local engine",
          nano: "Gemini Nano",
          "browser-model": "Browser model",
          cloud: "Cloud Gemini",
        }[s.ai.provider] +
        (s.ai.latencyMs > 0 ? " · " + Math.round(s.ai.latencyMs) + " ms" : "") +
        (s.ai.costLabel ? " · " + s.ai.costLabel : "");
    for (const a of ["mutate", "arrange", "critique"])
      act(a).disabled = s.ai.busy;
    act("song").disabled = !s.arrangement;
    act("song").textContent = s.songPlaying ? "Stop song" : "Play song";
    act("undo").disabled = !s.canUndo;
    for (const f of ["mid", "wav", "json"])
      act("export-" + f).disabled = s.exporting;
    message.textContent = s.message;
    if (s.arrangement !== previousArrangement) {
      previousArrangement = s.arrangement;
      sections.replaceChildren();
      s.arrangement?.sections.forEach((section, i) => {
        const b = document.createElement("button");
        b.dataset.section = String(i);
        b.textContent = section.name + " · " + section.bars + " bars";
        sections.append(b);
      });
    }
    Array.from(sections.children).forEach((b, i) =>
      b.setAttribute("aria-pressed", String(i === s.activeSection)),
    );
  }
  update(initial);
  draw();
  return {
    update,
    destroy() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      Array.from(held.keys()).forEach(off);
      controller.abort();
      root.replaceChildren();
    },
  };
}
