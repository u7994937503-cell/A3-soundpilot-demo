const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sandbox = { console, setTimeout, clearTimeout, globalThis: null };
sandbox.globalThis = sandbox;
vm.runInNewContext(fs.readFileSync(__dirname + '/a3-soundpilot-source-manager.js', 'utf8'), sandbox);
const API = sandbox.A3SoundPilotSourceManager;
const registry = API.createRegistry();
let resolveCalls = 0;
registry.register({ id: 'procedural-demo', canResolve: key => ['music-bed', 'forest-bed', 'danger-layer'].includes(key), resolve: key => {
  resolveCalls++;
  return { definition: { kind: 'oscillator', waveform: 'sine', frequency: key === 'music-bed' ? 110 : key === 'forest-bed' ? 180 : 72 } };
} });
const live = new Map();
const host = { createVoice(spec) {
  if (live.has(spec.id)) throw new Error('duplicate voice id');
  const voice = { spec, state: 'created', gain: spec.gain, startCount: 0,
    start() { if (this.state === 'started') return false; this.state = 'started'; this.startCount++; return true; },
    setGain(g) { this.gain = g; }, stop() { this.state = 'stopped'; live.delete(spec.id); }, dispose() { this.state = 'disposed'; live.delete(spec.id); } };
  live.set(spec.id, voice); return voice;
} };
const manager = API.create({ voiceHost: host, registry });
const planA = { context: { scene: 'Exploration' }, sources: [{ id: 'main-music', providerId: 'procedural-demo', sourceKey: 'music-bed', channel: 'music', gain: 0.65 }] };
assert.equal(manager.applyPlan(planA).changed, true);
assert.equal(manager.activeCount, 1);
const starts = live.get('main-music').startCount;
assert.equal(manager.applyPlan(planA).changed, false, 'identical plan must be idempotent');
assert.equal(live.get('main-music').startCount, starts, 'identical plan must not restart voice');
assert.equal(resolveCalls, 1, 'fingerprint short-circuit avoids redundant provider resolve');
const invalid = { sources: [{ id: 'bad', providerId: 'missing', sourceKey: 'x', channel: 'music' }] };
assert.throws(() => manager.applyPlan(invalid), /unknown provider/);
assert.equal(manager.activeCount, 1, 'invalid plan must preserve active soundscape');
const planB = { context: { scene: 'Forest' }, sources: [
  { id: 'main-music', providerId: 'procedural-demo', sourceKey: 'music-bed', channel: 'music', gain: 0.4 },
  { id: 'forest-ambience', providerId: 'procedural-demo', sourceKey: 'forest-bed', channel: 'environment', gain: 0.5 }
] };
assert.equal(manager.applyPlan(planB).activeCount, 2);
assert.equal(live.get('main-music').gain, 0.4);
assert.throws(() => manager.applyPlan({ sources: [planB.sources[0], planB.sources[0]] }), /duplicate source id/);
assert.throws(() => manager.applyPlan({ sources: [{ ...planB.sources[0], gain: 9 }] }), /gain/);
assert.throws(() => manager.applyPlan({ sources: [{ ...planB.sources[0], kind: 'one-shot' }] }), /one-shots are deferred/);
manager.applyPlan({ context: {}, sources: [planB.sources[0]] });
assert.equal(manager.activeCount, 1);
manager.dispose(); manager.dispose();
assert.equal(manager.activeCount, 0);
console.log('PASS: registry resolution, validation-before-mutation, idempotency, gain reconciliation, source add/remove, one-shot boundary, disposal');
