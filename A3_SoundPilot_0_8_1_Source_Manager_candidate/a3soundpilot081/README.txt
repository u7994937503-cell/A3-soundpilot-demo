A3 SoundPilot 0.8.1 — Source Provider Registry + Loop Source Manager
Candidate increment · 5 December 2026

SCOPE
This candidate adds a runtime-neutral Source Provider Registry and a Source Manager for declarative loop-source plans. It is not the complete 0.8.0 Adaptive Audio Runtime and does not replace the existing Engine, Orchestrator, or Voice Host.

FILES
- a3-soundpilot-source-manager.js — registry, plan validation, source reconciliation, idempotency, lifecycle cleanup.
- a3-soundpilot-0.8.1-source-manager-test.js — Node test using a deterministic mock Voice Host and procedural provider.

PLAN CONTRACT (candidate)
{
  context: { scene: "Exploration" },
  sources: [{
    id: "stable-runtime-source-id",
    providerId: "procedural-demo",
    sourceKey: "music-bed",
    channel: "music | environment | effects",
    kind: "loop",
    gain: 0.0,
    fadeInMs: 250,
    fadeMs: 250,
    fadeOutMs: 350
  }]
}
The plan contains semantic identifiers and desired state, not Web Audio nodes. Provider resolution yields a Voice Host definition. Source IDs must remain stable across plan updates.

BEHAVIOR
- Resolves and validates the full plan before changing active sources.
- Same canonical plan is a no-op; it does not restart voices or re-resolve providers.
- Adds, updates gain for, and retires loop voices by stable ID.
- Duplicate IDs, unknown providers, invalid channels/gains, and unsupported source kinds are rejected.
- Disposal stops managed voices but does not close the Engine's shared AudioContext.

BOUNDARY / KNOWN LIMITATION
Only loop sources are supported by this increment. One-shot lifecycle is deliberately rejected/deferred because the current Engine Voice Host does not yet expose a complete one-shot source contract. This candidate uses a mock host for unit tests; integration with the browser Engine and Orchestrator remains a next step. It has not been manually tested in Chrome.

TEST
node a3-soundpilot-0.8.1-source-manager-test.js
Expected: PASS summary for registry resolution, validation-before-mutation, idempotency, gain reconciliation, source add/remove, one-shot boundary, disposal.
