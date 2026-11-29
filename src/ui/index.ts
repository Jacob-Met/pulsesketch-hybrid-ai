import "./styles.css";
import type {
  AppState,
  UIActions,
  TrackId,
  MutationKind,
  InferenceMode,
} from "../types";
import { TRACK_IDS } from "../types";

const gear = [
  { key: "cutoff", name: "Cutoff", min: 80, max: 18000, log: true },
  { key: "resonance", name: "Resonance", min: 0.1, max: 18, log: true },
  { key: "attack", name: "Attack", min: 0.001, max: 2, log: true },
  { key: "decay", name: "Decay", min: 0.02, max: 2, log: true },
  { key: "drive", name: "Drive", min: 0, max: 1, log: false },
  { key: "swing", name: "Swing", min: 0, max: 0.75, log: false },
] as const;
const names = ["Lead synth", "Acid bass", "Drum kit", "Atmos pad"];
const colors = ["#ffae64", "#5ee1df", "#55e7a0", "#b2a8ff"];
const voiceIcons = [
  "M1 14L7 4V14L13 4V14L19 4",
  "M1 10C4 1 7 1 10 10S16 19 20 10",
  "M2 15V9M7 15V4M12 15V7M17 15V2",
  "M1 12Q6 3 11 12T21 12M1 8Q6 -1 11 8T21 8",
];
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
const fmt = (key: string, v: number) =>
  key === "cutoff"
    ? v >= 1000
      ? (v / 1000).toFixed(1) + "k"
      : Math.round(v) + " Hz"
    : key === "drive" || key === "swing"
      ? Math.round(v * 100) + "%"
      : key === "resonance"
        ? v.toFixed(1)
        : v >= 1
          ? v.toFixed(2) + " s"
          : Math.round(v * 1000) + " ms";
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
      <div class="mast-sub">PS—04　 /　 POLYMETRIC GROOVE INSTRUMENT</div><div class="mast-end"><span class="led"></span><span id="online-label"></span></div></header>
    <div class="session"><div><div class="eyebrow"><i></i> SESSION　01　 /　 LIVE PATCH</div><h1 id="groove-name"></h1><p class="quickstart">Press Play to hear the loop. Tap a step to rewrite it.</p></div>
      <div class="transport">${button("play", glyph(marks.play) + "<b>Play</b>", 'class="play" aria-keyshortcuts="Space"')}<div class="tempo"><label for="bpm">TEMPO</label><div><input type="number" min="60" max="180" id="bpm" aria-label="Tempo in BPM"><span>BPM</span></div></div><div class="tonal"><small>TONALITY</small><strong id="tonality"></strong></div></div></div>
    <div class="upper"><section class="panel monitor">${section("01　Stereo telemetry", '<div class="seg">' + button("scope", "Scope") + button("fft", "FFT") + "</div>")}
      <div class="screen"><div class="screen-top"><span>● <b id="signal-mode"></b></span><span id="signal-source"></span></div><canvas aria-label="Audio signal display"></canvas><div class="screen-foot"><span id="scope-readout"></span><span id="monitor-bars"></span></div></div></section>
    <section class="panel patch">${section("02　Voice architecture", '<span class="track-tag" id="patch-track"></span>')}
      <div class="knobs">${gear.map((g, i) => '<div class="dial-unit"><button type="button" role="slider" data-knob="' + i + '" aria-label="' + g.name + '" aria-valuemin="' + g.min + '" aria-valuemax="' + g.max + '"><span class="dial"></span><svg class="encoder" viewBox="0 0 100 100" aria-hidden="true"><circle class="ticks-ring" cx="50" cy="50" r="48"/><path class="arc-bed" d="M20.3 79.7 A42 42 0 1 1 79.7 79.7"/><path class="arc-value" pathLength="100" d="M20.3 79.7 A42 42 0 1 1 79.7 79.7"/></svg></button><b>' + g.name + "</b><output></output></div>").join("")}</div></section></div>
    <section class="panel sequence">${section("03　Pattern matrix", '<span class="sequence-head"><i class="indicator"></i> <b id="counter"></b> / 16</span>')}
    <div class="matrix"><div class="matrix-legend"><span>TRACK</span><div class="ticks">${Array.from({ length: 16 }, (_, i) => "<span>" + String(i + 1).padStart(2, "0") + "</span>").join("")}</div></div>
    ${TRACK_IDS.map((id, t) => `<div class="matrix-row" data-track="${id}" style="--voice:${colors[t]}"><div class="track-settings">${button("focus-" + id, '<span class="voice-icon">' + glyph(voiceIcons[t]) + "</span><b>" + names[t] + "</b>", 'aria-label="Focus ' + names[t] + '"')}${button("mute-" + id, "M", 'aria-label="Mute ' + names[t] + '" class="mute"')}</div><div class="pads">${Array.from({ length: 16 }, (_, i) => '<button aria-label="' + names[t] + " step " + (i + 1) + '" class="pad" data-step="' + i + '"><i></i></button>').join("")}</div></div>`).join("")}</div>
    <div class="seq-foot"><span class="legend-lit"></span> Enabled <span class="legend-dim"></span> Rest <span class="seq-help">Strike higher for louder steps</span><div class="step-length"><label for="volume">Level</label> <input id="volume" type="number" min="0" max="100" aria-label="Track volume percent"> % ${button("solo", "Solo", 'aria-label="Solo focused track"')} <label for="steps">Loop length</label> <input id="steps" type="number" min="1" max="16"></div></div></section>
    <div class="lower"><section class="panel ai-panel">${section("04　Hybrid AI arranger", '<button data-action="airplane" class="flight">' + glyph(marks.plane) + " Airplane mode</button>")}
      <label class="prompt-label" for="prompt">Musical direction · try a bassline or a five-part song</label><div class="prompt-row"><input id="prompt" maxlength="450" placeholder="Make the bassline darker and more syncopated…"><select id="mutation" aria-label="Mutation target"><option value="variation">Variation</option><option value="bass">Bassline</option><option value="drums">Drums</option><option value="chords">Chords</option><option value="patch">Patch</option></select>${button("mutate", "Mutate ↗", 'class="accent"')}</div><div class="ai-foot"><select aria-label="Inference mode" id="mode"><option value="prefer_on_device">Auto hybrid</option><option value="only_on_device">Device only</option><option value="only_in_cloud">Cloud only</option></select><output id="ai-status" aria-label="Last AI result"></output></div><p id="ai-route-hint" class="ai-route-hint"></p></section>
    <section class="panel output-panel">${section("05　Song desk", button("undo", glyph(marks.undo) + " Undo"))}<div class="file-actions">${button("arrange", "Arrange ↗")}${button("song", "Play song")}${button("critique", "Mix critique")}${button("save", "Save project")}</div><div class="file-actions exports"><span>EXPORT</span>${["wav", "mid", "json"].map((f) => button("export-" + f, "." + f)).join("")}</div><div id="sections"></div></section></div>
    <section class="panel keyboard">${section("06　Performance keys", '<span class="shortcut">Z–M / Q–P</span>')}<div class="piano">${pianoKeys.map((k, i) => '<button class="' + ([1, 3, 6, 8, 10].includes(i % 12) ? "black" : "white") + '" data-note="' + (48 + i) + '" aria-label="' + pitch(48 + i) + '"><span>' + k + "</span></button>").join("")}</div></section>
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
  const knobs = Array.from(
    root.querySelectorAll<HTMLButtonElement>("[data-knob]"),
  );
  const readKnob = (index: number) => {
    const key = gear[index].key;
    return key === "swing"
      ? state.groove.swing
      : state.groove.tracks[state.focusedTrack].patch[key];
  };
  const writeKnob = (i: number, norm: number) => {
    const g = gear[i];
    norm = Math.min(1, Math.max(0, norm));
    const v = g.log
      ? g.min * Math.pow(g.max / g.min, norm)
      : g.min + (g.max - g.min) * norm;
    if (g.key === "swing") actions.setSwing(v);
    else actions.setKnob(g.key, v);
  };
  knobs.forEach((knob, i) => {
    let origin = 0,
      norm = 0;
    const g = gear[i],
      current = () => normalize(readKnob(i), g.min, g.max, g.log);
    knob.addEventListener(
      "pointerdown",
      (e) => {
        knob.setPointerCapture(e.pointerId);
        origin = e.clientY;
        norm = current();
        knob.focus();
      },
      opt,
    );
    knob.addEventListener(
      "pointermove",
      (e) => {
        if (knob.hasPointerCapture(e.pointerId))
          writeKnob(i, norm + (origin - e.clientY) / 150);
      },
      opt,
    );
    knob.addEventListener(
      "keydown",
      (e) => {
        if (
          [
            "ArrowUp",
            "ArrowRight",
            "ArrowDown",
            "ArrowLeft",
            "Home",
            "End",
          ].includes(e.key)
        ) {
          e.preventDefault();
          writeKnob(
            i,
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? 1
                : current() +
                  (["ArrowUp", "ArrowRight"].includes(e.key) ? 0.02 : -0.02),
          );
        }
      },
      opt,
    );
  });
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
  const strikes = new WeakMap<Element,number>();
  root.addEventListener("pointerdown", e=>{const pad=(e.target as Element).closest(".pad");if(!pad)return;const rect=pad.getBoundingClientRect();strikes.set(pad,e.pointerType!=="mouse" && e.pressure>0 && e.pressure!==.5 ? e.pressure : 1-.78*(e.clientY-rect.top)/rect.height);},opt);
  root.addEventListener(
    "click",
    (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>("button");
      if (!b) return;
      if (b.dataset.action) commands[b.dataset.action]?.();
      else if (b.dataset.step !== undefined)
        actions.toggleStep(
          b.closest<HTMLElement>("[data-track]")!.dataset.track as TrackId,
          Number(b.dataset.step), e.detail ? strikes.get(b) : undefined,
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
      if (/^[1-4]$/.test(e.key)) {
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
        ? "L + R　/　MASTER"
        : names[TRACK_IDS.indexOf(state.focusedTrack)].toUpperCase();
      bars.textContent = live ? "FFT　/　PHASE" : "STANDBY";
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
      const wide = state.view === 'scope' ? .70 : .34;
      const traceWidth=w*wide, ringX=w-25, spectrumWidth=Math.max(12,w-traceWidth-60);
      const stereo=actions.getStereo();
      for (let ch=0;ch<stereo.length;ch++) {
        stereo[ch].getByteTimeDomainData(samples);ctx.beginPath();
        ctx.strokeStyle=ch?'#66d8ec':'#a8ffcb';ctx.shadowColor=ctx.strokeStyle;ctx.shadowBlur=4;
        for(let i=0;i<420;i++){const x=i*traceWidth/420,y=h*((ch?.72:.27)+(samples[i]-128)/235);if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();
      }
      ctx.shadowBlur=0; analyser.getByteFrequencyData(freq);
      for(let i=0;i<28;i++){const v=freq[Math.floor(1.28**i)]/255, bh=Math.max(1,h*.82*v);ctx.fillStyle=`hsl(${150-i*2} 72% ${45+v*21}%)`;ctx.fillRect(traceWidth+6+i*spectrumWidth/28,h-bh,Math.max(1,spectrumWidth/28-2),bh);}
      ctx.lineWidth=3;ctx.beginPath();ctx.strokeStyle='#24433e';ctx.arc(ringX,h/2,16,0,2*Math.PI);ctx.stroke();ctx.beginPath();ctx.strokeStyle='#ffb974';ctx.arc(ringX,h/2,16,-Math.PI/2,-Math.PI/2+(state.step%16+1)*Math.PI/8);ctx.stroke();ctx.fillStyle='#dfefe4';ctx.font='10px monospace';ctx.textAlign='center';ctx.fillText(String((state.step%16)+1).padStart(2,'0'),ringX,h/2+3);ctx.textAlign='start';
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
    routeHint = el("#ai-route-hint"),
    message = el("#message"),
    online = el("#online-label"),
    sections = el("#sections");
  const tick = (s: AppState) => {
    counter.textContent = String((s.playing ? s.step % 16 : 0) + 1).padStart(
      2,
      "0",
    );
    for (let t = 0; t < 4; t++) {
      const active = s.playing
        ? s.step % s.groove.tracks[TRACK_IDS[t]].length
        : -1;
      pads[t].forEach((p,i)=>{p.classList.toggle("current", i===active);p.classList.toggle("afterglow",active>=0 && i===(active+s.groove.tracks[TRACK_IDS[t]].length-1)%s.groove.tracks[TRACK_IDS[t]].length);});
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
    routeHint.textContent = s.airplane ? "Airplane mode overrides routing. No cloud requests." : {
      prefer_on_device: "Device first. Arrange and mix critique can use cloud; quick edits stay local.",
      only_on_device: "Device model if ready; otherwise the local engine. No cloud requests.",
      only_in_cloud: "Firebase AI Logic first when online; the local engine can take over on failure.",
    }[s.mode];
    readout.textContent =
      s.view === "scope" ? "TIME DOMAIN" : "FREQUENCY DOMAIN";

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
        p.disabled = i >= tr.length; p.classList.toggle("loop-end",i===tr.length-1);p.style.setProperty("--velocity",String(tr.steps[i].velocity));
        p.setAttribute("aria-pressed", String(tr.steps[i].active));
        p.title = names[index] + " · " + pitch(tr.steps[i].note);
      });
    });
    knobs.forEach((k, i) => {
      const g = gear[i],
        v = readKnob(i),
        f = fmt(g.key, v);
      k.querySelector(".arc-value")!.setAttribute("stroke-dasharray", `${normalize(v,g.min,g.max,g.log)*100} 100`);
      k.style.setProperty(
        "--angle",
        normalize(v, g.min, g.max, g.log) * 270 - 135 + "deg",
      );
      k.setAttribute("aria-valuenow", String(v));
      k.setAttribute("aria-valuetext", f);
      k.parentElement!.querySelector("output")!.textContent = f;
    });
    ai.dataset.provider = s.ai.busy || s.ai.latencyMs === 0 ? "" : s.ai.provider;
    ai.textContent = s.ai.busy
      ? "Working…"
      : s.ai.latencyMs === 0 ? "No AI result yet" : {
          local: "Local engine · no model",
          nano: "On-device · Gemini Nano",
          "browser-model": "On-device · browser model",
          cloud: "Cloud Gemini · Firebase AI Logic",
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
