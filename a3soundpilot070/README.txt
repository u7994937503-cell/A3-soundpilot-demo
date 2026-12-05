A3 SoundPilot 0.7.0
Audio Orchestration Core

Status: 0.7.0 candidate uploaded to GitHub; automated mock-engine checks and manual Chrome validation completed successfully.

Purpose:
Introduce a separate Audio Orchestrator as the single runtime authority for music, environment, and effects channel levels, while preserving the 0.6.0 persistent context and temporary overlay behavior.

Files:
- a3-soundpilot-audio.js
- a3-soundpilot-orchestrator.js
- A3_SoundPilot_0_7_0_test-harness.html

Architecture:
- Audio Engine owns AudioContext, persistent base context, temporary overlays, sound cue generation, state notifications, and low-level channel mixing.
- Audio Orchestrator subscribes to engine state changes, calculates the final three-channel mix, applies scene/profile baselines and temporary ducking, and calls the engine mixer interface.
- Scene changes no longer write music/environment gain values directly.
- The Orchestrator does not create a second AudioContext or duplicate overlay timers.

Default ducking policy:
- Combat: music x0.72; environment x0.90; effects x1.00.
- Danger: music x0.48; environment x0.72; effects x1.00.
- Danger takes precedence over Combat when both overlays are active.
- Channel targets are clamped to 0–1 and transitions are smoothed.

Compatibility:
- Existing 0.6.0 event names and context-restoration behavior are retained.
- This is a browser/Web Audio prototype, not a native Unity/Unreal integration.

Validation status:
- Node.js mock-Web-Audio test passed: startup baseline, scene baseline, Combat ducking, Danger priority, base-context change during overlays, Danger expiry preserving Combat, restoration, effects protection, and invalid-level validation.
- JavaScript syntax checks passed for the engine, orchestrator, and harness inline script.
- Manual Chrome validation completed on 5 December 2026: the tested scenarios behaved as expected, including Danger expiry preserving Combat and restoration to the current persistent base scene after Combat Ended.
- Combined validation: automated Node.js smoke test, JavaScript syntax checks, and user-confirmed manual Chrome testing passed.
