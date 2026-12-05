A3 SoundPilot 0.8.0
Adaptive Audio Runtime — Engine Voice Host foundation

Status: implementation candidate. Engine Voice Host and procedural oscillator/noise voices implemented. Automated Voice Host and 0.7.0 regression tests passed. Manual browser validation pending.

Purpose:
Introduce the first adaptive-source runtime capability while preserving the 0.7.0 persistent context, overlays, event behavior, three-channel mixer and Orchestrator policy.

Files:
- a3-soundpilot-audio.js
- a3-soundpilot-orchestrator.js
- A3_SoundPilot_0_8_0_test-harness.html
- a3-soundpilot-0.8.0-node-smoke-test.js
- a3-soundpilot-0.8.0-regression-test.js

Engine Voice Host:
- Engine exposes getVoiceHost() after audio startup. The returned host object is stable.
- createVoice({id, channel, definition, gain}) creates a source routed internally to music, environment, or effects.
- Initial source definitions: oscillator (sine, square, sawtooth, triangle) and deterministic seeded procedural noise.
- Voice handles expose start(), setGain(value, config), stop(config), dispose(), getState(), and onEnded(callback).
- Duplicate live IDs are rejected. Start and disposal are idempotent. Gain is finite and clamped to 0–1. Fade times are bounded.
- AudioContext, AudioNodes and channel GainNodes are never exposed. Voice outputs connect directly to the existing Engine-owned channel buses, preserving channel-level ducking.
- Explicit voice disposal releases only that voice. It does not close the shared AudioContext.

Compatibility:
- The 0.7.0 base context, overlays, Danger timer, state notifications, channel mixer and legacy baseline demo voice are retained.
- The 0.7.0 Orchestrator policy remains unchanged: Combat music x0.72 / environment x0.90 / effects x1.00; Danger music x0.48 / environment x0.72 / effects x1.00.
- Source Manager, declarative Audio Plan generation and migration of legacy one-shot cues are not yet implemented in this increment.
- This remains a browser/Web Audio prototype, not a native Unity/Unreal integration.

Validation:
- Node.js Voice Host smoke test passed: API availability and stability, input validation, oscillator/noise creation, idempotent start, gain updates, duplicate-ID protection, fade-stop lifecycle, disposal and state notifications.
- Node.js regression test passed with the 0.7.0 Orchestrator: startup mix, Mystery baseline, Combat ducking, Danger priority, base-context changes during overlays, Danger expiry, restoration, effects protection and invalid-level validation.
- JavaScript syntax checks passed for engine, orchestrator and both Node test files.
- Manual browser validation has not yet been completed. Do not treat this candidate as a completed release until the 0.8.0 harness has been tested in Chrome and the result recorded.
