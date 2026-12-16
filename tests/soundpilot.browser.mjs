import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.slice(1);
    const file = path.resolve(root, relative);
    assert.ok(file.startsWith(root + path.sep) || file === path.join(root, "index.html"));
    const body = await readFile(file);
    response.writeHead(200, { "content-type": mime[path.extname(file)] || "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
});

await new Promise((resolve) => server.listen(4173, "127.0.0.1", resolve));
let browser;
try {
  const browserType = process.env.BROWSER === "webkit" ? webkit : chromium;
  browser = await browserType.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });
  assert.equal(await page.title(), "OCEAN IN MOTION — FORMA STUDIO");
  assert.equal(await page.locator(".env").count(), 3);
  assert.equal(await page.locator("#oceanCanvas").evaluate((canvas) => canvas.width > 0), true);

  // The ocean canvas should not keep requesting frames while playback is idle.
  await page.evaluate(() => {
    window.__rafRequests = 0;
    const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      window.__rafRequests += 1;
      return nativeRequestAnimationFrame(callback);
    };
  });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__rafRequests), 0, "Idle canvas should not continuously redraw");

  await page.getByRole("button", { name: /Underwater/ }).click();
  assert.equal(await page.locator('[data-mode="underwater"]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#modeTitle").textContent(), "Underwater");
  assert.equal(await page.locator("#controls input[type=range]").count(), 3);

  const life = page.locator("#underwater-life");
  await life.evaluate((slider) => {
    slider.value = "75";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert.equal(await life.inputValue(), "75");
  assert.equal(await life.locator("xpath=..").locator("output").evaluate((output) => output.value), "75");

  await page.getByRole("button", { name: "Reset layers" }).click();
  assert.equal(await page.locator("#underwater-life").inputValue(), "30");

  // Delay AudioContext.resume so the startup-lock state can be observed deterministically.
  await page.evaluate(() => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    window.__originalAudioContextResume = AudioContextClass.prototype.resume;
    const originalResume = window.__originalAudioContextResume;
    AudioContextClass.prototype.resume = function () {
      return new Promise((resolve, reject) => {
        setTimeout(() => originalResume.call(this).then(resolve, reject), 300);
      });
    };
  });
  // Simulate Safari's Audio Session API and verify the app requests
  // playback mode from the explicit user-start gesture.
  await page.evaluate(() => {
    window.__requestedAudioSessionTypes = [];
    let sessionType = "auto";
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: {
        get type() { return sessionType; },
        set type(value) {
          sessionType = value;
          window.__requestedAudioSessionTypes.push(value);
        },
      },
    });
  });
  await page.getByRole("button", { name: "Begin listening" }).click();
  assert.equal(
    await page.evaluate(() => navigator.audioSession.type),
    "playback",
    "App should request playback audio session before starting Web Audio",
  );
  assert.deepEqual(
    await page.evaluate(() => window.__requestedAudioSessionTypes),
    ["playback"],
    "App should make one guarded playback-session request",
  );
  assert.equal(await page.locator("#playButton").isDisabled(), true, "Start control should lock while audio initializes");
  await page.waitForFunction(() => {
    const status = document.querySelector("#status").textContent;
    return status.startsWith("Listening to Underwater.") ||
      status.startsWith("Audio could not start");
  }, null, { timeout: 10000 });
  assert.equal(await page.locator("#playButton").isDisabled(), false, "Start control should unlock after audio initializes");
  await page.evaluate(() => {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    // Restore the native method after the controlled startup delay.
    AudioContextClass.prototype.resume = window.__originalAudioContextResume;
    delete window.__originalAudioContextResume;
  });
  assert.equal(
    await page.locator("#status").textContent().then((value) => value.startsWith("Listening to Underwater.")),
    true,
    `Audio start failed in browser: ${await page.locator("#status").textContent()} (cause: ${await page.locator("#status").getAttribute("data-audio-error")})`,
  );
  assert.ok(await page.evaluate(() => window.__rafRequests) > 0, "Canvas should animate during playback");
  // Switching environments and changing a layer must remain live during playback.
  await page.getByRole("button", { name: /Coast/ }).click();
  assert.equal(await page.locator("#status").textContent().then((value) => value.startsWith("Now listening to Coast.")), true);
  await page.getByRole("button", { name: /Underwater/ }).click();
  assert.equal(await page.locator("#status").textContent().then((value) => value.startsWith("Now listening to Underwater.")), true);
  const liveLife = page.locator("#underwater-life");
  await liveLife.evaluate((slider) => {
    slider.value = "60";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  assert.equal(await liveLife.inputValue(), "60");
  assert.equal(await liveLife.locator("xpath=..").locator("output").evaluate((output) => output.value), "60");

  await page.getByRole("button", { name: "Pause listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Sound paused."), null, { timeout: 5000 });
  await page.waitForTimeout(100);
  const pausedFrameCount = await page.evaluate(() => window.__rafRequests);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__rafRequests), pausedFrameCount, "Canvas should stop requesting frames after playback pauses");

  // Backgrounding the page should pause audio and leave a usable resume control.
  await page.getByRole("button", { name: "Begin listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Listening to Underwater."));
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Playback paused because the page went into the background."));
  assert.equal(await page.getByRole("button", { name: "Begin listening" }).count(), 1);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByRole("button", { name: "Begin listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Listening to Underwater."));
  await page.getByRole("button", { name: "Pause listening" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.startsWith("Sound paused."));

  for (const width of [820, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(150);
    const layout = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      canvas: document.querySelector("#oceanCanvas").getBoundingClientRect().width,
    }));
    assert.ok(layout.document <= layout.viewport, `Horizontal overflow at ${width}px: ${JSON.stringify(layout)}`);
    assert.ok(layout.canvas > 0);
  }

  assert.deepEqual(pageErrors, [], "The page should not emit uncaught JavaScript errors");
  console.log(`${process.env.BROWSER === "webkit" ? "WebKit" : "Chromium"} checks passed: load, environments, sliders, reset, audio start/pause, tablet and mobile layout.`);
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
