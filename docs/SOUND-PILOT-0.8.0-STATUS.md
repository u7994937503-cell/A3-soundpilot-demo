# A3 SoundPilot 0.8.0 — implementation status and next slice

Status note based on the repository inventory and the 0.8.0 candidate README. This document does not promote the candidate to a release and does not change the public demo.

## What is present

The repository contains a separate `A3SOUND PILOT 0.6.0` directory, the `a3soundpilot070` and `a3soundpilot080` implementation directories, and the 0.8.0 harness and regression test. The 0.8.0 candidate README describes an Engine Voice Host foundation implemented over the existing Web Audio engine.

The candidate's documented voice API includes:

- `getVoiceHost()` after audio startup;
- `createVoice({ id, channel, definition, gain })`;
- oscillator definitions (sine, square, sawtooth and triangle) and deterministic seeded procedural noise;
- voice lifecycle methods `start()`, `setGain()`, `stop()`, `dispose()`, `getState()` and `onEnded()`.

The README states that voice outputs route through Engine-owned music, environment and effects buses. It also records protections for duplicate live IDs, idempotent start/disposal, bounded gain and fade values, and the shared AudioContext lifecycle.

## What the current increment does not claim

The 0.8.0 README explicitly leaves these items unimplemented:

1. Source Manager;
2. declarative Audio Plan generation;
3. migration of legacy one-shot cues.

The candidate is a browser/Web Audio prototype, not a native Unity or Unreal integration. The README records user-confirmed manual Chrome validation on 5 December 2026; this is historical user-reported evidence, not a browser session independently observed by this workflow. The 0.8.0 candidate is not the same as the current Ocean in Motion demo engine in the repository root.

## Recommended next implementation slice

Keep the next increment narrow and independently testable:

1. **Source Manager contract:** define source registration, stable IDs, source type, channel routing, ownership and disposal semantics before adding a UI.
2. **Lifecycle tests:** cover duplicate IDs, invalid definitions, repeated start/stop/dispose, channel routing and cleanup after partial creation.
3. **Audio Plan boundary:** define a declarative, serialisable plan schema separately from execution. Validate plans before they can create or mutate voices.
4. **Legacy cue migration:** only after the Source Manager contract and plan validation are tested, map one legacy cue at a time and preserve the existing behavior as a regression baseline.

## Acceptance evidence required

For each slice, retain Node smoke/regression results and a browser harness check. Test that invalid plans create no voices, disposing one voice does not close the shared context, and every created voice is released on teardown. Record actual test commands and results; do not mark a check passed based only on static inspection.

## Scope and safety

This is documentation only. No application code, public demo, workflow, deployment setting, account setting or paid service is changed. Future code work should stay on a working branch and be proposed by pull request; do not merge to `main` or publish without explicit approval.
