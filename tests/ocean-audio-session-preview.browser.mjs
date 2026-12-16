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

    window.__birdRequests = [];
    window.fetch = async (url) => {
      window.__birdRequests.push(String(url));
      return new Response(new ArrayBuffer(16), { status: 200 });
    };
    AudioContextClass.prototype.decodeAudioData = function () {
      const buffer = this.createBuffer(1, this.sampleRate * 12, this.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        samples[i] = Math.sin(2 * Math.PI * 440 * i / this.sampleRate) * 0.08;
      }
      return Promise.resolve(buffer);
    };
  });
  await page.getByRole("button", { name: /Underwater/ }).click();
  await page.getByRole("button", { name: "Begin listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Listening to Underwater.") || document.querySelector("#status").textContent.startsWith("Audio could not start"));
  assert.match(await page.locator("#status").textContent(), /^Listening to Underwater\./);
  const events = await page.evaluate(() => window.__audioSessionEvents);
  assert.deepEqual(events.slice(0, 2), ["session:playback", "resume"], "Playback session must be requested before AudioContext resumes");
  assert.equal(await page.evaluate(() => navigator.audioSession.type), "playback");
  assert.deepEqual(errors, [], "Preview should not emit uncaught JavaScript errors");
  await page.getByRole("button", { name: "Pause listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Sound paused."));

  const birdLayer = await page.evaluate(async () => {
    const { SoundPilotEngine } = await import("./sound-engine.js");
    const engine = new SoundPilotEngine();
    engine.setEnvironment("surface");
    await engine.start();
    const birdNodes = engine.nodes.filter((node) => ["bird-song", "gull-calls"].includes(node.key));
    const gains = {};
    for (const node of birdNodes) {
      const nativeSetTarget = node.gain.gain.setTargetAtTime.bind(node.gain.gain);
      node.gain.gain.setTargetAtTime = (value, time, constant) => {
        gains[node.key] = value;
        return nativeSetTarget(value, time, constant);
      };
    }
    engine.applyMix();
    const result = {
      keys: birdNodes.map((node) => node.key).sort(),
      loops: birdNodes.every((node) => node.source.loop === true),
      durations: birdNodes.map((node) => node.source.buffer.duration),
      gains,
      requests: window.__birdRequests.slice(),
    };
    engine.dispose();
    return result;
  });
  assert.deepEqual(birdLayer.keys, ["bird-song", "gull-calls"], "Birds must use two authentic field-recording layers");
  assert.equal(birdLayer.loops, true, "Recorded bird layers should loop while enabled");
  assert.deepEqual(birdLayer.durations, [12, 12], "Decoded recording buffers should be connected to the audio graph");
  assert.ok(birdLayer.gains["bird-song"] > 0.04, "Natural birdsong should be audible at the default Birds setting");
  assert.ok(birdLayer.gains["gull-calls"] > 0.02, "Gull calls should be audible at the default Birds setting");
  assert.equal(birdLayer.requests.length, 4, "Both recordings should load for the app and for a fresh engine context");
  assert.ok(birdLayer.requests.some((url) => url.includes("Bird_singing.ogg.mp3")));
  assert.ok(birdLayer.requests.some((url) => url.includes("Gull_1.ogg.mp3")));
  assert.deepEqual(errors, [], "Preview should not emit uncaught JavaScript errors");
  process.stdout.write((process.env.BROWSER === "webkit" ? "WebKit" : "Chromium") + " audio-session and bird-call preview checks passed.\\n");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
