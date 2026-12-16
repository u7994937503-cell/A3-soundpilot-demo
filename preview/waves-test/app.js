import { SoundPilotEngine } from "../sound-engine.js";

const engine = new SoundPilotEngine();
const birds = [
  { src: "https://upload.wikimedia.org/wikipedia/commons/transcoded/2/2f/Birds_chirping_in_a_garden.ogg/Birds_chirping_in_a_garden.ogg.mp3", weight: 0.72 },
  { src: "https://upload.wikimedia.org/wikipedia/commons/transcoded/4/43/Gull_1.ogg/Gull_1.ogg.mp3", weight: 0.28 },
].map(({src,weight}) => {
  const audio = new Audio(src);
  audio.preload = "auto";
  audio.loop = true;
  audio.volume = 0;
  return {audio,weight};
});
const seaWaves = new Audio("https://upload.wikimedia.org/wikipedia/commons/transcoded/8/84/Sea_waves.wav/Sea_waves.wav.mp3");
seaWaves.preload = "auto";
seaWaves.loop = true;
seaWaves.volume = 0;

let source = "original";
let playing = false;
let starting = false;
let requestId = 0;
let waveLevel = 62;

const playButton = document.getElementById("playButton");
const status = document.getElementById("status");
const waveSlider = document.getElementById("waveLevel");
const waveValue = document.getElementById("waveValue");

function setMix() {
  engine.setLayers({
    wave: source === "original" ? waveLevel : 0,
    wind: 38,
    birds: 24,
  });
  seaWaves.volume = source === "recorded" ? (waveLevel / 100) * 0.55 : 0;
  for (const track of birds) track.audio.volume = 0.24 / 100 * 100 * track.weight;
}

function updateSourceButtons() {
  document.getElementById("originalSource").setAttribute("aria-pressed", String(source === "original"));
  document.getElementById("recordedSource").setAttribute("aria-pressed", String(source === "recorded"));
}

async function startAudio() {
  try {
    const session = navigator.audioSession;
    if (session && typeof session.type === "string") session.type = "playback";
  } catch {}
  setMix();
  const sounds = [
    ...birds.map(({audio}) => audio.play()),
    ...(source === "recorded" ? [seaWaves.play()] : []),
  ];
  await engine.start();
  const results = await Promise.allSettled(sounds);
  return results.filter((result) => result.status === "rejected").length;
}

function stopExternalAudio() {
  for (const {audio} of birds) {
    audio.pause();
    audio.currentTime = 0;
  }
  seaWaves.pause();
  seaWaves.currentTime = 0;
}

async function pauseAudio(message = "Sound paused. Your settings are kept.") {
  requestId += 1;
  playing = false;
  starting = false;
  playButton.disabled = false;
  playButton.textContent = "Begin listening";
  stopExternalAudio();
  status.textContent = message;
  await engine.stop();
}

async function chooseSource(nextSource) {
  source = nextSource;
  updateSourceButtons();
  setMix();
  if (playing) {
    if (source === "recorded") {
      const result = await seaWaves.play().then(() => true).catch(() => false);
      if (!result) status.textContent = "The real-wave recording could not load. The current mix is still available.";
      else status.textContent = "Listening to the real sea recording with the same birds and wind.";
    } else {
      seaWaves.pause();
      seaWaves.currentTime = 0;
      status.textContent = "Listening to the current wave mix with the same birds and wind.";
    }
  }
}

document.getElementById("originalSource").addEventListener("click", () => void chooseSource("original"));
document.getElementById("recordedSource").addEventListener("click", () => void chooseSource("recorded"));

waveSlider.addEventListener("input", () => {
  waveLevel = Number(waveSlider.value);
  waveValue.value = String(waveLevel);
  setMix();
});

playButton.addEventListener("click", async () => {
  if (playing) {
    await pauseAudio();
    return;
  }
  if (starting) return;
  starting = true;
  playButton.disabled = true;
  playButton.textContent = "Starting audio…";
  const request = ++requestId;
  try {
    const failures = await startAudio();
    if (request !== requestId || document.hidden) {
      await engine.stop();
      return;
    }
    playing = true;
    playButton.textContent = "Pause listening";
    status.textContent = source === "recorded"
      ? "Listening to the real sea recording with the same birds and wind."
      : "Listening to the current mix with the same birds and wind.";
    if (failures) status.textContent += " One or more recordings could not load; check the connection.";
  } catch (error) {
    if (request !== requestId) return;
    stopExternalAudio();
    status.textContent = "Audio could not start in this browser. Please try again.";
    status.dataset.error = error instanceof Error ? error.message : String(error);
    playButton.textContent = "Begin listening";
  } finally {
    if (request === requestId) {
      starting = false;
      playButton.disabled = false;
    }
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden && playing) void pauseAudio("Playback paused in the background. Press Begin listening to resume.");
});

document.getElementById("resetButton").addEventListener("click", () => {
  waveLevel = 62;
  waveSlider.value = "62";
  waveValue.value = "62";
  void chooseSource("original");
  status.textContent = "Reset to the current mix. The separate recording remains available for comparison.";
});

engine.setEnvironment("surface");
setMix();
updateSourceButtons();
window.__surfaceWaveTest = { engine, birds, seaWaves, get source(){return source;}, get waveLevel(){return waveLevel;}, get playing(){return playing;} };
