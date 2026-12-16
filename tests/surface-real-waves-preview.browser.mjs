import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = {
  "/": "preview/waves-test/index.html",
  "/app.js": "preview/waves-test/app.js",
  "/sound-engine.js": "preview/sound-engine.js",
};
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const relative = files[pathname];
    if (!relative) throw new Error("Not found");
    response.writeHead(200, { "content-type": mime[path.extname(relative)] || "application/octet-stream" });
    response.end(await readFile(path.join(root, relative)));
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});

await new Promise((resolve) => server.listen(4175, "127.0.0.1", resolve));
let browser;
try {
  const browserType = process.env.BROWSER === "webkit" ? webkit : chromium;
  browser = await browserType.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.__audioInstances = [];
    window.Audio = class {
      constructor(src) {
        this.src = src;
        this.loop = false;
        this.volume = 1;
        this.currentTime = 0;
        this.paused = true;
        this.playCount = 0;
        window.__audioInstances.push(this);
      }
      play() { this.paused = false; this.playCount += 1; return Promise.resolve(); }
      pause() { this.paused = true; }
    };
    const session = { _type: "auto" };
    Object.defineProperty(session, "type", {
      get() { return this._type; },
      set(value) { this._type = value; },
    });
    Object.defineProperty(window.navigator, "audioSession", {
      configurable: true,
      get() { return session; },
    });
  });
  await page.goto("http://127.0.0.1:4175/", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Begin listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Listening to the current mix"));
  let state = await page.evaluate(() => ({
    source: window.__surfaceWaveTest.source,
    wave: window.__surfaceWaveTest.engine.layers.wave,
    tracks: window.__audioInstances.map(({src,paused,loop}) => ({src,paused,loop})),
  }));
  assert.equal(state.source, "original");
  assert.equal(state.wave, 62, "The original synthesized wave layer should retain its existing default");
  assert.equal(state.tracks.length, 3, "The same two real bird recordings and one optional wave track should be prepared");
  assert.ok(state.tracks[0].src.includes("Birds_chirping_in_a_garden.ogg.mp3"));
  assert.ok(state.tracks[1].src.includes("Gull_1.ogg.mp3"));
  assert.ok(state.tracks.every((track) => track.loop));
  assert.equal(state.tracks[2].paused, true, "The optional real-wave recording must be silent in the current-mix mode");

  await page.getByRole("button", { name: /Real sea recording/ }).click();
  await page.waitForFunction(() => !window.__audioInstances[2].paused);
  state = await page.evaluate(() => ({
    source: window.__surfaceWaveTest.source,
    wave: window.__surfaceWaveTest.engine.layers.wave,
    volume: window.__audioInstances[2].volume,
  }));
  assert.equal(state.source, "recorded");
  assert.equal(state.wave, 0, "The synthetic wave layer must be muted for a fair A/B comparison");
  assert.ok(state.volume > 0, "The real recording must have an audible slider-controlled level");

  await page.locator("#waveLevel").evaluate((slider) => { slider.value = "80"; slider.dispatchEvent(new Event("input", { bubbles: true })); });
  state = await page.evaluate(() => ({
    waveLevel: window.__surfaceWaveTest.waveLevel,
    volume: window.__audioInstances[2].volume,
  }));
  assert.equal(state.waveLevel, 80);
  assert.ok(state.volume > 0.4 && state.volume <= 0.45, "Wave slider should control the real recording level");

  await page.getByRole("button", { name: /Current mix/ }).click();
  await page.waitForFunction(() => window.__audioInstances[2].paused);
  state = await page.evaluate(() => ({
    source: window.__surfaceWaveTest.source,
    wave: window.__surfaceWaveTest.engine.layers.wave,
  }));
  assert.equal(state.source, "original");
  assert.equal(state.wave, 80, "Switching back must restore the synthesized wave layer at the selected intensity");

  await page.getByRole("button", { name: "Pause listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Sound paused"));
  assert.equal(await page.evaluate(() => window.__audioInstances.every((track) => track.paused)), true);
  assert.deepEqual(errors, [], "Wave comparison should not emit uncaught JavaScript errors");
  process.stdout.write((process.env.BROWSER === "webkit" ? "WebKit" : "Chromium") + " Surface wave A/B preview checks passed.\n");
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
