import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SoundPilotEngine } from "../sound-engine.js";

function parameter() {
  const calls = [];
  return {
    calls,
    setTargetAtTime(value, time, constant) {
      assert.ok(Number.isFinite(value), `AudioParam received a non-finite value: ${value}`);
      assert.ok(Number.isFinite(time));
      assert.ok(Number.isFinite(constant));
      calls.push(value);
    },
  };
}

function attachFakeAudioGraph(engine) {
  engine.context = { currentTime: 1 };
  const keys = [
    "pink-900", "brown-180", "pink-2600",
    "tone-118", "tone-174", "tone-226", "tone-310", "pulse",
  ];
  engine.nodes = keys.map((key) => ({
    key,
    gain: { gain: parameter() },
  }));
  engine.lifeLfoDepth = { gain: parameter() };
  engine.lifeLfoFastDepthA = { gain: parameter() };
  engine.lifeLfoFastDepthB = { gain: parameter() };
}

test("all environments produce finite audio parameters", () => {
  const engine = new SoundPilotEngine();
  attachFakeAudioGraph(engine);

  for (const environment of ["surface", "coast", "underwater"]) {
    assert.doesNotThrow(() => engine.setEnvironment(environment));
    assert.doesNotThrow(() => engine.applyMix());
    for (const node of engine.nodes) {
      for (const value of node.gain.gain.calls) assert.ok(Number.isFinite(value));
    }
    for (const lfo of [engine.lifeLfoDepth, engine.lifeLfoFastDepthA, engine.lifeLfoFastDepthB]) {
      for (const value of lfo.gain.calls) assert.ok(Number.isFinite(value));
    }
  }
});

test("environment changes restore that environment's defaults", () => {
  const engine = new SoundPilotEngine();
  engine.setLayers({ wave: 0, wind: 0, birds: 0 });
  engine.setEnvironment("underwater");
  assert.deepEqual(engine.layers, { depth: 66, current: 48, life: 30 });
  engine.setEnvironment("surface");
  assert.deepEqual(engine.layers, { wave: 62, wind: 38, birds: 24 });
});

test("layer values are clamped before reaching audio parameters", () => {
  const engine = new SoundPilotEngine();
  attachFakeAudioGraph(engine);
  engine.setEnvironment("surface");
  engine.setLayers({ wave: 150, wind: -20, birds: 50 });

  const wave = engine.nodes.find((node) => node.key === "pink-900").gain.gain.calls.at(-1);
  const wind = engine.nodes.find((node) => node.key === "brown-180").gain.gain.calls.at(-1);
  const birds = engine.nodes.find((node) => node.key === "pink-2600").gain.gain.calls.at(-1);

  assert.equal(wave, 0.20);
  assert.equal(wind, 0);
  assert.equal(birds, 0.0325);
});


test("invalid layer values fall back to the environment defaults", () => {
  const engine = new SoundPilotEngine();
  attachFakeAudioGraph(engine);
  engine.setEnvironment("surface");
  engine.setLayers({ wave: "not-a-number", wind: Infinity });

  const wave = engine.nodes.find((node) => node.key === "pink-900").gain.gain.calls.at(-1);
  const wind = engine.nodes.find((node) => node.key === "brown-180").gain.gain.calls.at(-1);

  assert.equal(wave, 0.62 * 0.20);
  assert.equal(wind, 0.38 * 0.13);
});


test("underwater pulse and modulation use the raised mix levels", () => {
  const engine = new SoundPilotEngine();
  attachFakeAudioGraph(engine);
  engine.setEnvironment("underwater");

  const pulse = engine.nodes.find((node) => node.key === "pulse").gain.gain.calls.at(-1);
  assert.equal(pulse, 0.30 * 0.025);
  assert.equal(engine.lifeLfoDepth.gain.calls.at(-1), 0.30 * 0.018);
  assert.equal(engine.lifeLfoFastDepthA.gain.calls.at(-1), 0.30 * 0.005);
  assert.equal(engine.lifeLfoFastDepthB.gain.calls.at(-1), 0.30 * 0.0038);
});

test("the app loads the extracted engine as a module and keeps all three environments", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
  assert.ok(html.includes('<script type="module" src="./app.js"></script>'));
  assert.ok(app.includes('import { SoundPilotEngine } from "./sound-engine.js";'));
  for (const environment of ["surface", "coast", "underwater"]) {
    assert.ok(app.includes(`${environment}: {`));
  }
});
