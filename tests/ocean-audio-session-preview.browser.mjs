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
  assert.equal(recordings.length, 3, "Surface should use two real bird recordings and one real sea recording");
  assert.ok(recordings[0].src.includes("Birds_chirping_in_a_garden.ogg.mp3"));
  assert.ok(recordings[1].src.includes("Gull_1.ogg.mp3"));
  assert.ok(recordings[2].src.includes("Sea_waves.wav.mp3"), "Surface waves should use the selected real sea recording");
  assert.ok(recordings.every((track) => track.loop && !track.paused && track.playCount === 1));
  assert.ok(recordings[0].volume > recordings[1].volume, "Birdsong should sit in front of the quieter gull calls");
  assert.ok(recordings[2].volume > 0.3, "The real sea recording should follow the Surface wave intensity");
  const appSource = await page.evaluate(async () => (await fetch("/app.js")).text());
  assert.match(appSource, /if \(mode === "surface"\) layers\.wave = 0/, "Synthetic Surface waves must be muted when the real sea recording is active");
  const events = await page.evaluate(() => window.__audioSessionEvents);
  assert.deepEqual(events.slice(0, 2), ["session:playback", "resume"], "Playback session must be requested before AudioContext resumes");
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");

  // Switching to Coast pauses every Surface recording and starts two distinct
  // real coastal recordings, while the Coast wind remains an independent engine layer.
  await page.getByRole("button", { name: /Coast/ }).click();
  await page.waitForFunction(() => window.__birdAudioInstances.every((track, index) => index > 2 || track.paused));
  const coastStatus = await page.locator("#status").textContent();
  assert.match(coastStatus, /Coast/);
  const coastRecordings = await page.evaluate(() => window.__birdAudioInstances.slice(3).map(({ src, loop, volume, paused, playCount }) => ({ src, loop, volume, paused, playCount })));
  assert.equal(coastRecordings.length, 2, "Coast should use separate shore and coastal-life recordings");
  assert.ok(coastRecordings[0].src.includes("On_a_pebble_beach.ogg.mp3"));
  assert.ok(coastRecordings[1].src.includes("/soundscapes/121/public-media/audio"));
  assert.ok(coastRecordings.every((track) => track.loop && !track.paused && track.playCount === 1));
  assert.ok(coastRecordings[0].volume > coastRecordings[1].volume, "Pebble-shore waves should sit in front of distant coastal ambience");
  const coastSource = await page.evaluate(async () => (await fetch("/app.js")).text());
  assert.match(coastSource, /if \(mode === "coast"\) \{[\s\S]*?layers\.shore = 0;[\s\S]*?layers\.life = 0;/, "Synthetic shore and life textures must be muted while authentic Coast recordings are active");

  await page.getByRole("button", { name: "Pause listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Sound paused."));
  assert.equal(await page.evaluate(() => window.__birdAudioInstances.every((track) => track.paused)), true, "All field recordings must pause with the soundscape");
  assert.deepEqual(errors, [], "Preview should not emit uncaught JavaScript errors");
  process.stdout.write((process.env.BROWSER === "webkit" ? "WebKit" : "Chromium") + " audio-session and bird-call preview checks passed.\\n");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
