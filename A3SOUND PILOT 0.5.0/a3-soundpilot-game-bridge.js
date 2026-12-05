/* A3 SoundPilot Game Integration Layer 0.5.0
 * Normalizes game-side events and forwards them to the SDK.
 * This is a browser/JavaScript integration bridge, not a native Unity/Unreal plugin.
 */
(function (root) {
  "use strict";

  const EVENT_MAP = {
    player_moved: "PLAYER_MOVED",
    location_changed: "LOCATION_CHANGED",
    area_discovered: "AREA_DISCOVERED",
    object_interacted: "OBJECT_INTERACTED",
    danger_detected: "DANGER_DETECTED",
    combat_started: "COMBAT_STARTED",
    combat_ended: "COMBAT_ENDED",
    victory: "VICTORY",
    player_idle: "PLAYER_IDLE"
  };

  function create(options) {
    options = options || {};
    const sdk = options.sdk;
    if (!sdk || typeof sdk.dispatch !== "function") {
      throw new Error("Game Bridge requires an initialized SoundPilot SDK.");
    }

    const listeners = new Set();
    let sequence = 0;

    function send(gameEvent, data) {
      const key = String(gameEvent || "").trim().toLowerCase();
      const sdkEvent = EVENT_MAP[key] || EVENT_MAP[key.replace(/[\s-]+/g, "_")];
      if (!sdkEvent) {
        return { ok: false, error: "Unsupported game event: " + gameEvent };
      }

      const packet = {
        source: String((data && data.source) || "game"),
        gameEvent: key,
        sequence: ++sequence,
        sentAt: Date.now(),
        context: (data && data.context && typeof data.context === "object") ? data.context : {}
      };

      const result = sdk.dispatch(sdkEvent, packet);
      const response = {
        ok: result.ok,
        packet: packet,
        sdkEvent: sdkEvent,
        result: result
      };
      listeners.forEach(function (fn) { try { fn(response); } catch (_) {} });
      return response;
    }

    function onResponse(fn) {
      if (typeof fn !== "function") throw new Error("Response listener must be a function.");
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    }

    return {
      version: "0.5.0",
      send: send,
      onResponse: onResponse,
      getSupportedEvents: function () { return Object.keys(EVENT_MAP); }
    };
  }

  root.A3SoundPilotGameBridge = { version: "0.5.0", create: create };
})(window);
