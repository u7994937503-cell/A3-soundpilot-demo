A3 SoundPilot 0.6.0
Context Persistence & Restoration

Release date: 5 December 2026

Purpose:
This release validates persistent base-context handling and temporary audio-scene overlays.

Files:
- a3-soundpilot-audio.js
- A3_SoundPilot_0_6_0_test-harness.html

Validation:
Test 1 — Temporary Danger overlay expiration:
Danger overlay expires after approximately 4.5 seconds and the displayed state returns to the persistent base context.

Test 2 — Base-context change during active overlay:
The location changes from Mysterious Ruins to Forest while Combat is active. The persistent base context changes to Exploration. When Combat ends, the effective scene correctly returns to Exploration.

Test 3 — Overlapping overlays:
Combat remains active while Danger is triggered. Danger expires without cancelling Combat. When Combat ends, the scene returns to Exploration and active overlays become None.

Test status:
Three browser tests completed successfully in the local Chrome test harness.

Scope:
These tests validate the scenarios listed above. They do not constitute exhaustive validation of every possible event sequence.

Note:
The 0.6.0 files are committed to the repository on the main branch. The browser test harness was tested locally in Chrome; this does not mean the harness is deployed as a live GitHub Pages demo.
