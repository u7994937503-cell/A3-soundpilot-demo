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
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Listening to Surface.") || document.querySelector("#status").textContent.startsWith("Audio could not start"));
  assert.match(await page.locator("#status").textContent(), /^Listening to Surface\./);
  const recordings = await page.evaluate(() => window.__birdAudioInstances.map(({ src, loop, volume, paused, playCount }) => ({ src, loop, volume, paused, playCount })));
  assert.equal(recordings.length, 4, "The preview should create three Surface recordings plus one Coast recording");
  assert.ok(recordings[0].src.includes("Birds_chirping_in_a_garden.ogg.mp3"));
  assert.ok(recordings[1].src.includes("Gull_1.ogg.mp3"));
  assert.ok(recordings[2].src.includes("Sea_waves.wav.mp3"), "Surface waves should use the selected real sea recording");
  assert.ok(recordings.slice(0, 3).every((track) => track.loop && !track.paused && track.playCount === 1));
  assert.ok(recordings[3].src.includes("On_a_pebble_beach.ogg.mp3") && recordings[3].paused, "The Coast recording must exist but remain paused in Surface");
  assert.ok(recordings[0].volume > recordings[1].volume, "Birdsong should sit in front of the quieter gull calls");
  assert.ok(recordings[2].volume > 0.3, "The real sea recording should follow the Surface wave intensity");
  const appSource = await page.evaluate(async () => (await fetch("/app.js")).text());
  assert.match(appSource, /if \(mode === "surface"\) layers\.wave = 0/, "Synthetic Surface waves must be muted when the real sea recording is active");
  await page.getByRole("button", { name: /Coast/ }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Now listening to Coast."));
  const coastTracks = await page.evaluate(() => window.__birdAudioInstances.map(({ src, loop, volume, paused, playCount }) => ({ src, loop, volume, paused, playCount })));
  assert.equal(coastTracks.length, 4, "Coast should add one dedicated real shoreline recording");
  assert.ok(coastTracks[3].src.includes("On_a_pebble_beach.ogg.mp3"), "Coast should use the public-domain pebble beach field recording");
  assert.ok(coastTracks[3].loop && !coastTracks[3].paused && coastTracks[3].playCount === 1);
  assert.ok(coastTracks[3].volume > 0.3, "The Coast shore recording should follow its own slider");
  assert.ok(coastTracks.slice(0, 3).every((track) => track.paused), "Surface recordings must stop when Coast is selected");
  assert.match(appSource, /if \(mode === "coast"\) layers\.shore = 0/, "Synthetic Coast surf must be muted when the field recording is active");
  const events = await page.evaluate(() => window.__audioSessionEvents);
  assert.deepEqual(events.slice(0, 2), ["session:playback", "resume"], "Playback session must be requested before AudioContext resumes");
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");
  assert.deepEqual(errors, [], "Preview should not emit uncaught JavaScript errors");
  await page.getByRole("button", { name: "Pause listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Sound paused."));
  assert.equal(await page.evaluate(() => window.__birdAudioInstances.every((track) => track.paused)), true, "All field recordings must pause with the soundscape");

  assert.deepEqual(errors, [], "Preview should not emit uncaught JavaScript errors");
  process.stdout.write((process.env.BROWSER === "webkit" ? "WebKit" : "Chromium") + " audio-session and bird-call preview checks passed.\\n");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
