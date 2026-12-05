A3 SoundPilot 0.5.0 — Game Integration Layer

WHAT THIS VERSION DOES
- Adds a game-facing JavaScript bridge.
- Normalizes semantic game event names (e.g. danger_detected) to SDK event names.
- Adds event sequence numbers, source labels and context payloads.
- Forwards events through the already tested 0.4.2 SDK and audio engine.
- Includes an interactive browser harness to simulate a game sending events.

FILES
- A3_SoundPilot_0_5_0_test-harness.html
- a3-soundpilot-game-bridge.js
- a3-soundpilot-sdk.js
- a3-soundpilot-audio.js

TEST
1. Extract all files into one folder.
2. Open A3_SoundPilot_0_5_0_test-harness.html in Chrome.
3. Press Start Audio & Connect.
4. Send Location Changed, Area Discovered, Danger Detected, Combat Ended and Victory.
5. Check that the sound changes and the Event Trace shows the game event -> SDK event -> audio scene.

IMPORTANT SCOPE
This is a JavaScript/browser integration bridge and a stable event contract.
It is NOT yet a native Unity package or Unreal Engine plugin. Those require separate
engine-specific adapters and testing inside the corresponding game engines.
