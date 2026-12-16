import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const relative = pathname === "/" ? "preview/index.html" : path.join("preview", pathname.slice(1));
    const file = path.resolve(root, relative);
    assert.ok(file.startsWith(root + path.sep));
    response.writeHead(200, { "content-type": mime[path.extname(file)] || "application/octet-stream" });
    response.end(await readFile(file));
  } catch { response.writeHead(404); response.end("Not found"); }
});

await new Promise((resolve) => server.listen(4174, "127.0.0.1", resolve));
let browser;
try {
  const browserType = process.env.BROWSER === "webkit" ? webkit : chromium;
  browser = await browserType.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__birdAudioInstances = [];
    window.Audio = class {
      constructor(src) { this.src = src; this.loop = false; this.volume = 1; this.currentTime = 0; this.paused = true; this.playCount = 0; window.__birdAudioInstances.push(this); }
      play() { this.paused = false; this.playCount += 1; return Promise.resolve(); }
      pause() { this.paused = true; }
    };
    window.__audioSessionEvents = [];
    const session = { _type: "auto" };
    Object.defineProperty(session, "type", {
      get() { return this._type; },
      set(value) { window.__audioSessionEvents.push("session:" + value); this._type = value; },
    });
    Object.defineProperty(window.navigator, "audioSession", {
      configurable: true,
      get() { return session; },
    });
  });
  await page.goto("http://127.0.0.1:4174/", { waitUntil: "networkidle" });
  assert.equal(await page.evaluate(() => navigator.audioSession?.type), "auto", "Audio Session API mock must be present before the app loads");
  await page.evaluate(() => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const nativeResume = AudioContextClass.prototype.resume;
    AudioContextClass.prototype.resume = function () {
      window.__audioSessionEvents.push("resume");
      return nativeResume.call(this);
    };
  });
  await page.getByRole("button", { name: /Surface/ }).click();
  await page.getByRole("button", { name: "Begin listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Listening to Underwater.") || document.querySelector("#status").textContent.startsWith("Audio could not start"));
  assert.match(await page.locator("#status").textContent(), /^Listening to Surface\./);
  const recordings = await page.evaluate(() => window.__birdAudioInstances.map(({ src, loop, volume, paused, playCount }) => ({ src, loop, volume, paused, playCount })));
  assert.equal(recordings.length, 2, "Surface should use two real bird recordings");
  assert.ok(recordings[0].src.includes("Birds_chirping_in_a_garden.ogg.mp3"));
  assert.ok(recordings[1].src.includes("Gull_1.ogg.mp3"));
  assert.ok(recordings.every((track) => track.loop && !track.paused && track.playCount === 1));
  assert.ok(recordings[0].volume > recordings[1].volume, "Birdsong should sit in front of the quieter gull calls");
  const events = await page.evaluate(() => window.__audioSessionEvents);
  assert.deepEqual(events.slice(0, 2), ["session:playback", "resume"], "Playback session must be requested before AudioContext resumes");
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");
  assert.deepEqual(errors, [], "Preview should not emit uncaught JavaScript errors");
  await page.getByRole("button", { name: "Pause listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Sound paused."));
  assert.equal(await page.evaluate(() => window.__birdAudioInstances.every((track) => track.paused)), true, "Bird recordings must pause with the soundscape");

  const birdLayer = await page.evaluate(async () => {
    const { SoundPilotEngine } = await import("./sound-engine.js");
    const engine = new SoundPilotEngine();
    engine._createAudioGraph();
    const bird = engine.nodes.find((node) => node.key === "bird-calls");
    let targetGain = null;
    if (bird) {
      const nativeSetTarget = bird.gain.gain.setTargetAtTime.bind(bird.gain.gain);
      bird.gain.gain.setTargetAtTime = (value, time, constant) => {
        targetGain = value;
        return nativeSetTarget(value, time, constant);
      };
    }
    engine.setEnvironment("surface");
    const samples = bird?.source.buffer.getChannelData(0);
    const peak = samples ? samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0) : 0;
    const result = {
      exists: Boolean(bird),
      loops: bird?.source.loop === true,
      duration: bird?.source.buffer.duration ?? 0,
      peak,
      targetGain,
      highpass: bird?.highpass.frequency.value ?? 0,
      lowpass: bird?.lowpass.frequency.value ?? 0,
    };
    engine.dispose();
    return result;
  });
  assert.equal(birdLayer.exists, true, "Surface must have a dedicated bird-call layer");
  assert.equal(birdLayer.loops, true, "Bird calls should form a continuous, repeating ambience");
  assert.equal(birdLayer.duration, 8);
  assert.ok(birdLayer.peak > 0.1, "Synthesized bird-call buffer must contain audible signal");
  assert.ok(birdLayer.targetGain > 0.07, "Bird-call layer should be clearly present at the default Birds setting");
  assert.ok(birdLayer.highpass >= 1400 && birdLayer.lowpass >= 5000, "Bird calls should retain a clear upper-frequency range");
  assert.deepEqual(errors, [], "Preview should not emit uncaught JavaScript errors");
  process.stdout.write((process.env.BROWSER === "webkit" ? "WebKit" : "Chromium") + " audio-session and bird-call preview checks passed.\\n");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
