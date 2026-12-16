import { SoundPilotEngine } from "./sound-engine.js";

const presets = {
  surface: {
    title: "Surface",
    description: "A wide, open space shaped by waves, wind and distant birds.",
    items: [["Waves", "wave", 62], ["Wind", "wind", 38], ["Birds", "birds", 24]],
  },
  coast: {
    title: "Coast",
    description: "The meeting place of water and land, with a gentle shore and living air.",
    items: [["Shore waves", "shore", 58], ["Sea breeze", "breeze", 35], ["Coastal life", "life", 22]],
  },
  underwater: {
    title: "Underwater",
    description: "Move beneath the surface into depth, slow currents and subtle signs of life.",
    items: [["Depth", "depth", 66], ["Currents", "current", 48], ["Life", "life", 30]],
  },
};

const engine = new SoundPilotEngine();

// Authentic field recordings, hosted by Wikimedia Commons (both public domain / CC0).
// The longer birdsong is the foreground layer; the short herring-gull call sits farther back.
const birdRecordings = [
  {
    name: "Garden birdsong",
    src: "https://upload.wikimedia.org/wikipedia/commons/transcoded/2/2f/Birds_chirping_in_a_garden.ogg/Birds_chirping_in_a_garden.ogg.mp3",
    weight: 0.72,
  },
  {
    name: "Herring gull",
    src: "https://upload.wikimedia.org/wikipedia/commons/transcoded/4/43/Gull_1.ogg/Gull_1.ogg.mp3",
    weight: 0.28,
  },
].map((recording) => {
  const audio = new Audio(recording.src);
  audio.preload = "auto";
  audio.loop = true;
  audio.volume = 0;
  return { ...recording, audio };
});

// The selected Surface wave layer uses this authentic looping sea recording.
// Synthetic wave noise is muted in the engine; wind and the real bird tracks remain.
const seaWaves = new Audio("https://upload.wikimedia.org/wikipedia/commons/transcoded/8/84/Sea_waves.wav/Sea_waves.wav.mp3");
seaWaves.preload = "auto";
seaWaves.loop = true;
seaWaves.volume = 0;

function updateBirdRecordingMix() {
  const intensity = Math.max(0, Math.min(100, values["surface-birds"] ?? 24)) / 100;
  for (const recording of birdRecordings) {
    recording.audio.volume = intensity * recording.weight;
  }
}

function updateSeaWaveMix() {
  const intensity = Math.max(0, Math.min(100, values["surface-wave"] ?? 62)) / 100;
  seaWaves.volume = mode === "surface" ? intensity * 0.55 : 0;
}

function startSurfaceRecordings() {
  updateBirdRecordingMix();
  updateSeaWaveMix();
  return Promise.allSettled([
    ...birdRecordings.map(({ audio }) => audio.play()),
    seaWaves.play(),
  ]);
}

// Coast uses a separate public-domain pebble-shore recording and a CC0
// Mediterranean sea-breeze ambience. These tracks are independent of Surface.
const coastShore = new Audio("https://upload.wikimedia.org/wikipedia/commons/transcoded/7/73/On_a_pebble_beach.ogg/On_a_pebble_beach.ogg.mp3");
coastShore.preload = "auto";
coastShore.loop = true;
coastShore.volume = 0;

const coastLife = new Audio("https://www.panor.tech/soundscape/api/soundscapes/121/public-media/audio");
coastLife.preload = "auto";
coastLife.loop = true;
coastLife.volume = 0;

function updateCoastRecordingMix() {
  const shore = Math.max(0, Math.min(100, values["coast-shore"] ?? 58)) / 100;
  const life = Math.max(0, Math.min(100, values["coast-life"] ?? 22)) / 100;
  coastShore.volume = mode === "coast" ? shore * 0.62 : 0;
  coastLife.volume = mode === "coast" ? life * 0.22 : 0;
}

function startCoastRecordings() {
  updateCoastRecordingMix();
  return Promise.allSettled([coastShore.play(), coastLife.play()]);
}

function pauseCoastRecordings() {
  for (const audio of [coastShore, coastLife]) {
    audio.pause();
    audio.currentTime = 0;
  }
}

function pauseFieldRecordings() {
  for (const { audio } of birdRecordings) {
    audio.pause();
    audio.currentTime = 0;
  }
  seaWaves.pause();
  seaWaves.currentTime = 0;
  pauseCoastRecordings();
}
let mode = "surface";
let playing = false;
let starting = false;
let playbackRequest = 0;
let values = {};

const oceanCanvas = document.getElementById("oceanCanvas");
const visualCaption = document.getElementById("visualCaption");
const visualCtx = oceanCanvas.getContext("2d");
const controls = document.getElementById("controls");
const status = document.getElementById("status");
const playButton = document.getElementById("playButton");

let visualWidth = 0;
let visualHeight = 0;
let animationFrame = null;

function resizeOcean() {
  const rect = oceanCanvas.getBoundingClientRect();
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  visualWidth = rect.width;
  visualHeight = rect.height;
  oceanCanvas.width = Math.round(rect.width * pixelRatio);
  oceanCanvas.height = Math.round(rect.height * pixelRatio);
  visualCtx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  renderOcean();
}

window.addEventListener("resize", resizeOcean);
if ("ResizeObserver" in window) {
  new ResizeObserver(resizeOcean).observe(oceanCanvas.parentElement);
}
resizeOcean();

function drawOcean() {
  const width = visualWidth;
  const height = visualHeight;
  if (!width || !height) {
    animationFrame = null;
    return;
  }

  const time = playing ? performance.now() / 1000 : 0;
  const mix = {};
  presets[mode].items.forEach(([, key, initial]) => {
    mix[key] = (values[`${mode}-${key}`] ?? initial) / 100;
  });

  const context = visualCtx;
  context.clearRect(0, 0, width, height);
  const gradient = context.createLinearGradient(0, 0, 0, height);

  if (mode === "underwater") {
    gradient.addColorStop(0, "#24534f");
    gradient.addColorStop(0.55, "#153d3d");
    gradient.addColorStop(1, "#0a2429");
  } else if (mode === "coast") {
    gradient.addColorStop(0, "#548071");
    gradient.addColorStop(0.5, "#28645c");
    gradient.addColorStop(1, "#153b39");
  } else {
    gradient.addColorStop(0, "#477a70");
    gradient.addColorStop(0.55, "#24584f");
    gradient.addColorStop(1, "#143a35");
  }

  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  if (mode !== "underwater") {
    const strength = mode === "surface" ? mix.wave : mix.shore;
    for (let j = 0; j < 5; j++) {
      const base = height * (0.38 + j * 0.105);
      const amplitude = 4 + strength * 10 + j * 1.5;
      const phase = time * (0.55 + j * 0.09) + j * 1.7;
      context.beginPath();
      for (let x = 0; x <= width; x += 4) {
        const y = base
          + Math.sin(x * 0.012 + phase) * amplitude
          + Math.sin(x * 0.025 - phase * 0.7) * amplitude * 0.32;
        if (x === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.strokeStyle = `rgba(210,235,220,${0.10 + strength * 0.13 - j * 0.012})`;
      context.lineWidth = 1.2 + j * 0.25;
      context.stroke();
    }

    if (mode === "coast") {
      for (let i = 0; i < 24; i++) {
        const x = ((i * 73 + time * 9) % (width + 30)) - 15;
        const y = height * 0.23 + (i % 5) * 7;
        context.fillStyle = "rgba(231,239,215,.18)";
        context.fillRect(x, y, 1.5, 1.5);
      }
    } else {
      for (let i = 0; i < 3; i++) {
        context.beginPath();
        context.arc(width * (0.18 + i * 0.31) + Math.sin(time * 0.3 + i) * 8, height * (0.2 + i * 0.08), 1.3, 0, Math.PI * 2);
        context.fillStyle = "rgba(239,246,225,.55)";
        context.fill();
      }
    }
  } else {
    const current = mix.current || 0;
    const life = mix.life || 0;

    for (let j = 0; j < 7; j++) {
      const y = height * (0.2 + j * 0.105);
      const phase = time * (0.25 + j * 0.025) + j * 1.3;
      context.beginPath();
      for (let x = 0; x <= width; x += 4) {
        const drift = Math.sin(x * 0.009 + phase) * (5 + current * 13);
        const ripple = Math.sin(x * 0.021 - phase * 1.7) * 2.5;
        const lineY = y + drift + ripple;
        if (x === 0) context.moveTo(x, lineY);
        else context.lineTo(x, lineY);
      }
      context.strokeStyle = `rgba(170,220,207,${0.08 + current * 0.13})`;
      context.lineWidth = 1.1;
      context.stroke();
    }

    for (let i = 0; i < 22; i++) {
      const speed = 0.12 + (i % 5) * 0.035;
      const x = (i * 47 + Math.sin(time * speed + i) * 9 + width * 0.02) % width;
      const y = (((i * 31 - (playing ? time * (8 + life * 16) : 0)) % (height + 20)) + height + 20) % (height + 20);
      context.beginPath();
      context.arc(x, y, 1 + (i % 3) * 0.65, 0, Math.PI * 2);
      context.strokeStyle = `rgba(204,235,220,${0.12 + life * 0.35})`;
      context.lineWidth = 1;
      context.stroke();
    }

    const pulse = playing ? Math.sin(time * 1.15) * 0.5 + 0.5 : 0.25;
    const glow = context.createRadialGradient(width * 0.52, height * 0.56, 3, width * 0.52, height * 0.56, 42 + life * 34);
    glow.addColorStop(0, `rgba(177,225,207,${0.04 + life * 0.10 * pulse})`);
    glow.addColorStop(1, "rgba(177,225,207,0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
  }

  animationFrame = playing ? requestAnimationFrame(drawOcean) : null;
}

function renderOcean() {
  if (animationFrame === null) animationFrame = requestAnimationFrame(drawOcean);
}

function currentLayerValues() {
  const layers = Object.fromEntries(
    presets[mode].items.map(([, key, initial]) => [
      key,
      values[`${mode}-${key}`] ?? initial,
    ]),
  );
  // Real sea recording replaces, rather than layers on top of, synthetic Surface waves.
  if (mode === "surface") layers.wave = 0;
  if (mode === "coast") {
    // The real pebble-shore recording replaces synthetic shore noise; the
    // coastal-life recording replaces the synthetic life texture.
    layers.shore = 0;
    layers.life = 0;
  }
  return layers;
}

function buildControls() {
  const preset = presets[mode];
  document.getElementById("modeTitle").textContent = preset.title;
  document.getElementById("modeDescription").textContent = preset.description;
  controls.innerHTML = "";

  preset.items.forEach(([label, key, initial]) => {
    const id = `${mode}-${key}`;
    if (values[id] === undefined) values[id] = initial;

    const wrapper = document.createElement("div");
    wrapper.className = "control";

    const labelElement = document.createElement("label");
    labelElement.htmlFor = id;
    labelElement.innerHTML = `<span>${label}</span><output>${values[id]}</output>`;

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "100";
    slider.value = values[id];
    slider.id = id;
    slider.setAttribute("aria-label", `${label} intensity`);
    slider.addEventListener("input", () => {
      values[id] = Number(slider.value);
      labelElement.querySelector("output").value = slider.value;
      engine.setLayers(currentLayerValues());
      updateBirdRecordingMix();
      updateSeaWaveMix();
      updateCoastRecordingMix();
      renderOcean();
    });

    wrapper.append(labelElement, slider);
    controls.append(wrapper);
  });

  document.querySelectorAll(".env").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  });

  engine.setLayers(currentLayerValues());
  updateBirdRecordingMix();
  updateSeaWaveMix();
  updateCoastRecordingMix();
  renderOcean();
  visualCaption.textContent = mode === "underwater"
    ? "A living world beneath the surface"
    : mode === "coast"
      ? "Where the water meets the shore"
      : "A quiet surface, in motion";
}

async function pausePlayback(message) {
  playbackRequest += 1;
  playing = false;
  renderOcean();
  starting = false;
  playButton.disabled = false;
  playButton.textContent = "Begin listening";
  status.textContent = message;
  pauseFieldRecordings();
  await engine.stop();
}

playButton.addEventListener("click", async () => {
  if (playing) {
    await pausePlayback("Sound paused. Your layer settings are kept.");
    return;
  }
  if (starting) return;

  starting = true;
  playButton.disabled = true;
  playButton.textContent = "Starting audio…";
  const request = ++playbackRequest;
  try {
    engine.setEnvironment(mode);
    engine.setLayers(currentLayerValues());

    // Request playback during the user's click gesture when Safari exposes the API.
    try {
      const audioSession = navigator.audioSession;
      if (audioSession && typeof audioSession.type === "string") {
        audioSession.type = "playback";
      }
    } catch {
      // The API is optional; browsers without it keep the normal Web Audio path.
    }

    const recordingPlayback = mode === "surface"
      ? startSurfaceRecordings()
      : mode === "coast"
        ? startCoastRecordings()
        : Promise.resolve([]);
    await engine.start();
    const recordingResults = await recordingPlayback;
    const recordingFailures = recordingResults.filter((result) => result.status === "rejected").length;
    if (request !== playbackRequest || document.hidden) {
      await engine.stop();
      return;
    }
    playing = true;
    renderOcean();
    playButton.textContent = "Pause listening";
    delete status.dataset.audioError;
    status.textContent = `Listening to ${presets[mode].title}. Adjust the layers to shape the sound.` + ((mode === "surface" || mode === "coast") && recordingFailures ? " One or more field recordings could not load; check the connection." : "");
  } catch (error) {
    if (request !== playbackRequest) return;
    status.dataset.audioError = error instanceof Error ? error.message : String(error);
    playing = false;
    pauseFieldRecordings();
    playButton.textContent = "Begin listening";
    status.textContent = "Audio could not start in this browser. Please try again.";
  } finally {
    if (request === playbackRequest) {
      starting = false;
      playButton.disabled = false;
    }
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && (playing || engine.context)) {
    void pausePlayback("Playback paused because the page went into the background. Press Begin listening to resume.");
  }
});

document.getElementById("resetButton").addEventListener("click", () => {
  presets[mode].items.forEach(([, key, initial]) => {
    values[`${mode}-${key}`] = initial;
  });
  buildControls();
  status.textContent = `The ${presets[mode].title.toLowerCase()} layers have been reset.`;
});

document.querySelectorAll(".env").forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    engine.setEnvironment(mode);
    buildControls();
    if (playing) {
      pauseFieldRecordings();
      if (mode === "surface") void startSurfaceRecordings();
      else if (mode === "coast") void startCoastRecordings();
      status.textContent = `Now listening to ${presets[mode].title}. Shape the layers below.`;
    }
  });
});

engine.setEnvironment(mode);
buildControls();
