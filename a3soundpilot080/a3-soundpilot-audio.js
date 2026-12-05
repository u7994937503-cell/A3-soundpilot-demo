/* A3 SoundPilot Audio Engine 0.8.0
 * Adaptive Audio Runtime — Engine Voice Host foundation.
 * Preserves 0.7.0 context, overlay, cue and channel-mixer behavior.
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
    const voices = new Map();
    const dangerDuration = Number(options.dangerDuration) > 0 ? Number(options.dangerDuration) : 4500;
    const CHANNELS = { music: null, environment: null, effects: null };
    let voiceHostApi = null;

    function ensureNodes() {
      if (ctx) return;
      if (!Ctx) throw new Error("Web Audio API is not supported by this browser.");
      ctx = new Ctx();
      master = ctx.createGain(); musicGain = ctx.createGain(); envGain = ctx.createGain(); fxGain = ctx.createGain();
      musicGain.connect(master); envGain.connect(master); fxGain.connect(master); master.connect(ctx.destination);
      CHANNELS.music = musicGain; CHANNELS.environment = envGain; CHANNELS.effects = fxGain;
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

    function clampGain(value) {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error("Voice gain must be a finite number.");
      return Math.max(0, Math.min(1, n));
    }

    function boundedSeconds(value, fallback) {
      const n = Number(value);
      if (!Number.isFinite(n)) return fallback;
      return Math.max(0, Math.min(10, n / 1000));
    }

    function createVoiceNode(definition) {
      if (!definition || typeof definition !== "object") throw new Error("Voice definition is required.");
      if (definition.kind === "oscillator") {
        const allowed = ["sine", "square", "sawtooth", "triangle"];
        const waveform = definition.waveform || "sine";
        const frequency = Number(definition.frequency);
        if (!allowed.includes(waveform)) throw new Error("Unsupported oscillator waveform.");
        if (!Number.isFinite(frequency) || frequency < 1 || frequency > 20000) throw new Error("Oscillator frequency must be between 1 and 20000 Hz.");
        const node = ctx.createOscillator();
        node.type = waveform;
        node.frequency.setValueAtTime(frequency, ctx.currentTime);
        return { node, loop: true, kind: "oscillator" };
      }
      if (definition.kind === "noise") {
        if (typeof ctx.createBuffer !== "function" || typeof ctx.createBufferSource !== "function") {
          throw new Error("This AudioContext does not support procedural noise sources.");
        }
        const seconds = Math.max(0.25, Math.min(4, Number(definition.bufferSeconds) || 2));
        const sampleRate = ctx.sampleRate || 44100;
        const buffer = ctx.createBuffer(1, Math.floor(sampleRate * seconds), sampleRate);
        const data = buffer.getChannelData(0);
        let seed = 2166136261;
        const seedText = String(definition.seed || "a3-soundpilot-noise");
        for (let i = 0; i < seedText.length; i++) seed = Math.imul(seed ^ seedText.charCodeAt(i), 16777619) >>> 0;
        for (let i = 0; i < data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          data[i] = (seed / 4294967295) * 2 - 1;
        }
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.loop = true;
        return { node, loop: true, kind: "noise" };
      }
      throw new Error("Unsupported voice definition kind.");
    }

    function createVoiceHost() {
      return {
        createVoice(spec) {
          if (!started) throw new Error("Start the Audio Engine before creating voices.");
          if (!spec || typeof spec !== "object") throw new Error("Voice specification is required.");
          const id = typeof spec.id === "string" ? spec.id.trim() : "";
          if (!id) throw new Error("Voice id must be a non-empty string.");
          if (voices.has(id)) throw new Error("A live voice with id '" + id + "' already exists.");
          const channel = spec.channel;
          if (!Object.prototype.hasOwnProperty.call(CHANNELS, channel)) throw new Error("Voice channel must be music, environment, or effects.");
          const targetGain = clampGain(spec.gain == null ? 1 : spec.gain);
          const built = createVoiceNode(spec.definition);
          const output = ctx.createGain();
          output.gain.setValueAtTime(0.0001, ctx.currentTime);
          built.node.connect(output);
          output.connect(CHANNELS[channel]);
          let state = "created", disposed = false, ended = false, stopTimer = null;
          let currentGain = targetGain;
          const endedListeners = new Set();

          function notifyEnded() {
            if (ended) return;
            ended = true;
            state = "ended";
            endedListeners.forEach(function (fn) { try { fn(); } catch (_) {} });
            endedListeners.clear();
            if (!disposed) dispose();
          }
          function clearStopTimer() {
            if (stopTimer !== null) { root.clearTimeout(stopTimer); stopTimer = null; }
          }
          function dispose() {
            if (disposed) return;
            disposed = true;
            clearStopTimer();
            try { if (state === "started" || state === "stopping") built.node.stop(); } catch (_) {}
            try { built.node.disconnect(); } catch (_) {}
            try { output.disconnect(); } catch (_) {}
            state = "disposed";
            voices.delete(id);
            if (!ended) {
              ended = true;
              endedListeners.forEach(function (fn) { try { fn(); } catch (_) {} });
              endedListeners.clear();
            }
          }
          if (typeof built.node.addEventListener === "function") built.node.addEventListener("ended", notifyEnded, { once: true });
          else built.node.onended = notifyEnded;

          const handle = {
            start(config) {
              if (disposed) throw new Error("Cannot start a disposed voice.");
              if (state === "started" || state === "stopping") return false;
              config = config || {};
              const fade = boundedSeconds(config.fadeInMs, 0.02);
              const now = ctx.currentTime;
              try { built.node.start(now); } catch (error) { throw new Error("Voice start failed: " + error.message); }
              state = "started";
              output.gain.cancelScheduledValues(now);
              output.gain.setValueAtTime(0.0001, now);
              if (fade > 0) output.gain.setTargetAtTime(Math.max(0.0001, currentGain), now, Math.max(0.005, fade / 3));
              else output.gain.setValueAtTime(currentGain, now);
              return true;
            },
            setGain(value, config) {
              if (disposed || ended) throw new Error("Cannot change gain on an inactive voice.");
              currentGain = clampGain(value);
              config = config || {};
              const fade = boundedSeconds(config.fadeMs, 0.02);
              const now = ctx.currentTime;
              output.gain.cancelScheduledValues(now);
              if (fade > 0) output.gain.setTargetAtTime(Math.max(0.0001, currentGain), now, Math.max(0.005, fade / 3));
              else output.gain.setValueAtTime(currentGain, now);
              return currentGain;
            },
            stop(config) {
              if (disposed || ended || state === "stopping") return false;
              if (state === "created") { dispose(); return true; }
              config = config || {};
              const fade = boundedSeconds(config.fadeOutMs, 0);
              const now = ctx.currentTime;
              state = "stopping";
              output.gain.cancelScheduledValues(now);
              if (fade > 0) {
                output.gain.setTargetAtTime(0.0001, now, Math.max(0.005, fade / 3));
                try { built.node.stop(now + fade + 0.025); } catch (_) { notifyEnded(); }
                stopTimer = root.setTimeout(function () { stopTimer = null; if (!disposed) dispose(); }, Math.ceil((fade + 0.05) * 1000));
              } else {
                try { built.node.stop(now); } catch (_) {}
                dispose();
              }
              return true;
            },
            dispose,
            getState() { return { id, channel, kind: built.kind, state, gain: currentGain }; },
            onEnded(callback) {
              if (typeof callback !== "function") throw new Error("Ended callback must be a function.");
              if (ended || disposed) callback();
              else endedListeners.add(callback);
              return function () { endedListeners.delete(callback); };
            }
          };
          voices.set(id, handle);
          return handle;
        },
        getVoiceState(id) { const voice = voices.get(id); return voice ? voice.getState() : null; },
        get activeVoiceCount() { return voices.size; }
      };
    }

    function getVoiceHost() {
      if (!started) throw new Error("Start the Audio Engine before requesting the Voice Host.");
      if (!voiceHostApi) voiceHostApi = createVoiceHost();
      return voiceHostApi;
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
      if (duration > 0) overlay.timer = root.setTimeout(function () { removeOverlay(key); refreshScene(); }, duration);
      overlays.set(key, overlay);
      refreshScene();
      if (key === "danger") playCue("Danger");
    }
    function clearOverlays() { Array.from(overlays.keys()).forEach(removeOverlay); refreshScene(); }
    async function start() {
      ensureNodes(); await ctx.resume();
      if (!started) {
        started = true;
        // Preserve the 0.7.0 baseline demonstration voice during the host migration.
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
      getVoiceHost, playCue,
      get version() { return "0.8.0"; }
    };
  }
  root.A3SoundPilotAudio = { version: "0.8.0", create };
})(window);
