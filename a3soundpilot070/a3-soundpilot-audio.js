/* A3 SoundPilot Audio Engine 0.7.0
 * Context Persistence & Restoration + Mixer boundary
 * Owns AudioContext, persistent context, overlays and sound cue generation.
 * Scene state does not write channel levels; the Audio Orchestrator owns mix decisions.
 */
(function (root) {
  "use strict";

  function create(options) {
    options = options || {};
    const Ctx = root.AudioContext || root.webkitAudioContext;
    let ctx = null, master = null, musicGain = null, envGain = null, fxGain = null;
    let started = false, profile = "Adventure", intensity = 0.42;
    let currentScene = "Exploration", ambientOscillator = null;
    const baseContext = { scene: "Exploration", location: null };
    const overlays = new Map(), log = [], stateListeners = new Set();
    const dangerDuration = Number(options.dangerDuration) > 0 ? Number(options.dangerDuration) : 4500;
    const SCENES = ["Mystery", "Exploration", "Adventure", "Action"];

    function ensureNodes() {
      if (ctx) return;
      if (!Ctx) throw new Error("Web Audio API is not supported by this browser.");
      ctx = new Ctx();
      master = ctx.createGain(); musicGain = ctx.createGain(); envGain = ctx.createGain(); fxGain = ctx.createGain();
      musicGain.connect(master); envGain.connect(master); fxGain.connect(master); master.connect(ctx.destination);
      master.gain.value = 0.72;
      musicGain.gain.value = 0.20; envGain.gain.value = 0.16; fxGain.gain.value = 0.30;
    }

    function tone(freq, duration, volume, type) {
      ensureNodes();
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), ctx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain); gain.connect(fxGain); osc.start(); osc.stop(ctx.currentTime + duration + 0.03);
    }

    function playCue(type) {
      if (!started) return;
      if (type === "Discovery") {
        tone(880, 0.55, 0.17, "triangle");
        root.setTimeout(function () { if (ctx && ctx.state !== "closed") tone(1175, 0.7, 0.13, "sine"); }, 170);
      } else if (type === "Danger") {
        tone(110, 0.8, 0.18, "sawtooth");
      } else if (type === "Victory") {
        tone(523, 0.35, 0.16, "triangle");
        root.setTimeout(function () { if (ctx && ctx.state !== "closed") tone(659, 0.4, 0.15, "triangle"); }, 180);
      }
    }

    function normalizeScene(value) {
      if (typeof value !== "string") return null;
      const v = value.trim().toLowerCase();
      const aliases = {
        mystery: "Mystery", ruins: "Mystery", ancient_ruins: "Mystery", mysterious_ruins: "Mystery",
        exploration: "Exploration", forest: "Exploration", adventure: "Adventure", action: "Action"
      };
      return aliases[v] || null;
    }

    function resolveContextScene(context) {
      if (!context || typeof context !== "object") return null;
      for (const candidate of [context.audioScene, context.worldState, context.scene]) {
        const scene = normalizeScene(candidate);
        if (scene) return scene;
      }
      if (typeof context.location === "string") {
        const value = context.location.toLowerCase();
        if (value.includes("ruin") || value.includes("ancient") || value.includes("temple")) return "Mystery";
        if (value.includes("forest")) return "Exploration";
      }
      return null;
    }

    function getEffectiveScene() { return overlays.size > 0 ? "Danger" : baseContext.scene; }

    function getState() {
      return {
        started, profile, scene: currentScene,
        baseContext: { scene: baseContext.scene, location: baseContext.location },
        overlays: Array.from(overlays.entries()).map(function (entry) {
          return { key: entry[0], type: entry[1].type, startedAt: entry[1].startedAt };
        }),
        log: log.slice(0, 12)
      };
    }

    function notifyStateChange() {
      const state = getState();
      stateListeners.forEach(function (fn) { try { fn(state); } catch (_) {} });
    }

    function applyScene(scene) {
      currentScene = scene;
      log.unshift({ time: new Date().toLocaleTimeString(), scene, baseScene: baseContext.scene, overlays: Array.from(overlays.keys()) });
      if (log.length > 30) log.pop();
      // Deliberately no GainNode writes here. The Orchestrator owns final channel levels.
      notifyStateChange();
    }

    function refreshScene() { applyScene(getEffectiveScene()); }

    function updateBaseContext(context) {
      if (!context || typeof context !== "object") return;
      if (typeof context.location === "string") baseContext.location = context.location;
      const scene = resolveContextScene(context);
      if (scene) baseContext.scene = scene;
      refreshScene();
    }

    function removeOverlay(key) {
      const overlay = overlays.get(key);
      if (!overlay) return;
      if (overlay.timer) root.clearTimeout(overlay.timer);
      overlays.delete(key);
    }

    function addOverlay(key, duration) {
      removeOverlay(key);
      const overlay = { type: "Danger", startedAt: Date.now(), timer: null };
      if (duration > 0) {
        overlay.timer = root.setTimeout(function () { removeOverlay(key); refreshScene(); }, duration);
      }
      overlays.set(key, overlay);
      refreshScene();
      if (key === "danger") playCue("Danger");
    }

    function clearOverlays() { Array.from(overlays.keys()).forEach(removeOverlay); refreshScene(); }

    async function start() {
      ensureNodes(); await ctx.resume();
      if (!started) {
        started = true;
        ambientOscillator = ctx.createOscillator();
        const ambientGain = ctx.createGain();
        ambientOscillator.type = "sine"; ambientOscillator.frequency.value = 110; ambientGain.gain.value = 0.0001;
        ambientOscillator.connect(ambientGain); ambientGain.connect(musicGain); ambientOscillator.start();
        ambientGain.gain.setTargetAtTime(0.045, ctx.currentTime, 0.7);
        ambientOscillator.frequency.setTargetAtTime(130, ctx.currentTime + 0.2, 2.5);
      }
      refreshScene();
      return true;
    }

    function handleEvent(event) {
      if (!started) throw new Error("Press Start Audio before sending game events.");
      if (!event || typeof event.type !== "string") throw new Error("Invalid game event.");
      const type = event.type, payload = event.payload || {}, context = payload.context || {};
      switch (type) {
        case "LOCATION_CHANGED": updateBaseContext(context); break;
        case "PLAYER_MOVED": case "PLAYER_IDLE": if (resolveContextScene(context)) updateBaseContext(context); break;
        case "COMBAT_STARTED": addOverlay("combat", 0); break;
        case "COMBAT_ENDED": removeOverlay("combat"); removeOverlay("danger"); refreshScene(); break;
        case "DANGER_DETECTED": addOverlay("danger", dangerDuration); break;
        case "VICTORY": removeOverlay("combat"); removeOverlay("danger"); refreshScene(); playCue("Victory"); break;
        case "AREA_DISCOVERED": case "OBJECT_INTERACTED": playCue("Discovery"); break;
        default: break;
      }
      return getState();
    }

    function setProfile(value) {
      if (typeof value !== "string" || !value.trim()) throw new Error("Profile must be a non-empty string.");
      profile = value;
      intensity = value === "Action" ? 0.75 : value === "Mystery" ? 0.22 : 0.42;
      refreshScene();
    }

    function setLevels(levels, config) {
      ensureNodes(); levels = levels || {}; config = config || {};
      const timeConstant = Number.isFinite(Number(config.timeConstant)) ? Math.max(0.01, Math.min(3, Number(config.timeConstant))) : 0.25;
      function clamp(value) {
        const n = Number(value);
        if (!Number.isFinite(n)) throw new Error("Mix levels must be finite numbers.");
        return Math.max(0, Math.min(1, n));
      }
      const t = ctx.currentTime;
      [["music", musicGain], ["environment", envGain], ["effects", fxGain]].forEach(function (pair) {
        if (levels[pair[0]] != null) pair[1].gain.setTargetAtTime(clamp(levels[pair[0]]), t, timeConstant);
      });
      return { music: levels.music, environment: levels.environment, effects: levels.effects };
    }

    function setContext(context) { updateBaseContext(context || {}); return getState(); }
    function onStateChange(fn) {
      if (typeof fn !== "function") throw new Error("State listener must be a function.");
      stateListeners.add(fn);
      return function () { stateListeners.delete(fn); };
    }

    return {
      start, handleEvent, setProfile, setLevels, setContext, clearOverlays, getState, onStateChange,
      playCue,
      get version() { return "0.7.0"; }
    };
  }

  root.A3SoundPilotAudio = { version: "0.7.0", create };
})(window);
