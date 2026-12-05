/* A3 SoundPilot SDK 0.4.2
 * Small browser SDK: dispatches validated game events to the attached audio engine.
 */
(function (root) {
  "use strict";
  const ALLOWED = new Set([
    "PLAYER_MOVED", "LOCATION_CHANGED", "AREA_DISCOVERED",
    "OBJECT_INTERACTED", "DANGER_DETECTED", "COMBAT_STARTED",
    "COMBAT_ENDED", "VICTORY", "PLAYER_IDLE"
  ]);

  function create(options) {
    options = options || {};
    let engine = options.audioEngine || null;
    const listeners = new Set();

    function attachAudioEngine(nextEngine) {
      if (!nextEngine || typeof nextEngine.handleEvent !== "function") {
        throw new Error("A3 SoundPilot SDK: audio engine must expose handleEvent(event).");
      }
      engine = nextEngine;
      return true;
    }

    function dispatch(name, payload) {
      if (!ALLOWED.has(name)) {
        return { ok: false, error: "Unknown event: " + name };
      }
      const event = {
        type: name,
        payload: payload || {},
        timestamp: Date.now()
      };
      listeners.forEach(function (fn) { try { fn(event); } catch (_) {} });
      if (!engine) {
        return { ok: false, error: "Audio engine is not attached.", event: event };
      }
      try {
        const response = engine.handleEvent(event);
        return { ok: true, event: event, response: response };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err), event: event };
      }
    }

    function onEvent(fn) {
      if (typeof fn !== "function") throw new Error("Listener must be a function.");
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    }

    return {
      version: "0.4.2",
      attachAudioEngine: attachAudioEngine,
      dispatch: dispatch,
      onEvent: onEvent,
      getAvailableEvents: function () { return Array.from(ALLOWED); }
    };
  }

  root.A3SoundPilotSDK = { version: "0.4.2", create: create };
})(window);
