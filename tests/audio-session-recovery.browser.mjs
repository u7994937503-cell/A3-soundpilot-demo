import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.slice(1);
    const file = path.resolve(root, relative);
    assert.ok(file.startsWith(root + path.sep));
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(await readFile(file));
  } catch {
    response.writeHead(404);
    response.end("Not found");
  }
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
    const history = [];
    let type = "auto";
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: {
        get type() { return type; },
        set type(value) { type = value; history.push(value); },
      },
    });
    window.__audioSessionHistory = history;
  });
  await page.goto("http://127.0.0.1:4174/preview/audio-session-recovery.html");
  await page.getByRole("button", { name: "Run recovery test" }).click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Peak signal RMS:"), null, { timeout: 10000 });
  assert.deepEqual(await page.evaluate(() => window.__audioSessionHistory), ["ambient", "playback"]);
  assert.match(await page.locator("#status").textContent(), /Final session type: playback/);
  assert.match(await page.locator("#status").textContent(), /Peak signal RMS: 0\./);
  assert.deepEqual(errors, []);
  console.log(`${process.env.BROWSER === "webkit" ? "WebKit" : "Chromium"} audio-session recovery page checks passed.`);
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
