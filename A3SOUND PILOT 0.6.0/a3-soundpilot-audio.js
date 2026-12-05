
/* A3 SoundPilot Audio Engine 0.6.0
 * Context Persistence & Restoration
 * Persistent world context + temporary event overlays.
 */
(function (root) {
  "use strict";

  function create(options) {
    options = options || {};

    const Ctx = root.AudioContext || root.webkitAudioContext;

    let ctx = null;
    let master = null;
    let musicGain = null;
    let envGain = null;
    let fxGain = null;

    let started = false;
    let profile = "Adventure";
    let intensity = 0.42;
    let currentScene = "Exploration";

    const baseContext = {
      scene: "Exploration",
      location: null
    };

    const overlays = new Map();
    const log = [];
    const dangerDuration = Number(options.dangerDuration) > 0
      ? Number(options.dangerDuration)
      : 4500;

    let ambientOscillator = null;

    const SCENES = [
      "Mystery",
      "Exploration",
      "Adventure",
      "Action"
    ];

    function ensureNodes() {
      if (ctx) return;

      if (!Ctx) {
        throw new Error("Web Audio API is not supported by this browser.");
      }

      ctx = new Ctx();

      master = ctx.createGain();
      musicGain = ctx.createGain();
      envGain = ctx.createGain();
      fxGain = ctx.createGain();

      musicGain.connect(master);
      envGain.connect(master);
      fxGain.connect(master);
      master.connect(ctx.destination);

      master.gain.value = 0.72;
      musicGain.gain.value = 0.20;
      envGain.gain.value = 0.16;
      fxGain.gain.value = 0.30;
    }

    function tone(freq, duration, volume, type) {
      ensureNodes();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);

      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        Math.max(0.001, volume),
        ctx.currentTime + 0.04
      );
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        ctx.currentTime + duration
      );

      osc.connect(gain);
      gain.connect(fxGain);

      osc.start();
      osc.stop(ctx.currentTime + duration + 0.03);
    }

    function playCue(type) {
      if (!started) return;

      if (type === "Discovery") {
        tone(880, 0.55, 0.17, "triangle");
        root.setTimeout(function () {
          if (ctx && ctx.state !== "closed") {
            tone(1175, 0.7, 0.13, "sine");
          }
        }, 170);
      }

      if (type === "Danger") {
        tone(110, 0.8, 0.18, "sawtooth");
      }

      if (type === "Victory") {
        tone(523, 0.35, 0.16, "triangle");
        root.setTimeout(function () {
          if (ctx && ctx.state !== "closed") {
            tone(659, 0.4, 0.15, "triangle");
          }
        }, 180);
      }
    }

    function normalizeScene(value) {
      if (typeof value !== "string") return null;

      const v = value.trim().toLowerCase();

      const aliases = {
        mystery: "Mystery",
        ruins: "Mystery",
        ancient_ruins: "Mystery",
        mysterious_ruins: "Mystery",
        exploration: "Exploration",
        forest: "Exploration",
        adventure: "Adventure",
        action: "Action"
      };

      return aliases[v] || null;
    }

    function resolveContextScene(context) {
      if (!context || typeof context !== "object") return null;

      const candidates = [
        context.audioScene,
        context.worldState,
        context.scene
      ];

      for (const candidate of candidates) {
        const scene = normalizeScene(candidate);
        if (scene) return scene;
      }

      const location = context.location;

      if (typeof location === "string") {
        const value = location.toLowerCase();

        if (
          value.includes("ruin") ||
          value.includes("ancient") ||
          value.includes("temple")
        ) {
          return "Mystery";
        }

        if (value.includes("forest")) {
          return "Exploration";
        }
      }

      return null;
    }

    function getEffectiveScene() {
      if (overlays.size > 0) {
        return "Danger";
      }

      return baseContext.scene;
    }

    function applyScene(scene) {
      if (!started) {
        currentScene = scene;
        return;
      }

      ensureNodes();

      currentScene = scene;

      const t = ctx.currentTime;

      const musicTarget =
        scene === "Mystery" ? 0.07 :
        scene === "Danger" ? 0.34 :
        scene === "Action" ? 0.28 :
        scene === "Adventure" ? 0.22 :
        0.20;

      const envTarget =
        scene === "Mystery" ? 0.28 :
        scene === "Danger" ? 0.13 :
        0.16;

      musicGain.gain.cancelScheduledValues(t);
      envGain.gain.cancelScheduledValues(t);

      musicGain.gain.setTargetAtTime(
        musicTarget * (0.65 + intensity),
        t,
        0.8
      );

      envGain.gain.setTargetAtTime(envTarget, t, 0.6);

      log.unshift({
        time: new Date().toLocaleTimeString(),
        scene: scene,
        baseScene: baseContext.scene,
        overlays: Array.from(overlays.keys())
      });

      if (log.length > 30) log.pop();
    }

    function refreshScene() {
      applyScene(getEffectiveScene());
    }

    function updateBaseContext(context) {
      if (!context || typeof context !== "object") return;

      if (typeof context.location === "string") {
        baseContext.location = context.location;
      }

      const scene = resolveContextScene(context);

      if (scene) {
        baseContext.scene = scene;
      }

      refreshScene();
    }

    function removeOverlay(key) {
      const overlay = overlays.get(key);
      if (!overlay) return;

      if (overlay.timer) {
        root.clearTimeout(overlay.timer);
      }

      overlays.delete(key);
    }

    function addOverlay(key, duration) {
      removeOverlay(key);

      const overlay = {
        type: "Danger",
        startedAt: Date.now(),
        timer: null
      };

      if (duration > 0) {
        overlay.timer = root.setTimeout(function () {
          removeOverlay(key);
          refreshScene();
        }, duration);
      }

      overlays.set(key, overlay);
      refreshScene();
      playCue("Danger");
    }

    function clearOverlays() {
      Array.from(overlays.keys()).forEach(removeOverlay);
      refreshScene();
    }

    async function start() {
      ensureNodes();
      await ctx.resume();

      if (!started) {
        started = true;

        ambientOscillator = ctx.createOscillator();
        const ambientGain = ctx.createGain();

        ambientOscillator.type = "sine";
        ambientOscillator.frequency.value = 110;
        ambientGain.gain.value = 0.0001;

        ambientOscillator.connect(ambientGain);
        ambientGain.connect(musicGain);
        ambientOscillator.start();

        ambientGain.gain.setTargetAtTime(
          0.045,
          ctx.currentTime,
          0.7
        );

        ambientOscillator.frequency.setTargetAtTime(
          130,
          ctx.currentTime + 0.2,
          2.5
        );
      }

      refreshScene();
      return true;
    }

    function handleEvent(event) {
      if (!started) {
        throw new Error("Press Start Audio before sending game events.");
      }

      if (!event || typeof event.type !== "string") {
        throw new Error("Invalid game event.");
      }

      const type = event.type;
      const payload = event.payload || {};
      const context = payload.context || {};

      switch (type) {
        case "LOCATION_CHANGED":
          updateBaseContext(context);
          break;

        case "PLAYER_MOVED":
        case "PLAYER_IDLE":
          if (resolveContextScene(context)) {
            updateBaseContext(context);
          }
          break;

        case "COMBAT_STARTED":
          addOverlay("combat", 0);
          break;

        case "COMBAT_ENDED":
          removeOverlay("combat");
          removeOverlay("danger");
          refreshScene();
          break;

        case "DANGER_DETECTED":
          addOverlay("danger", dangerDuration);
          break;

        case "VICTORY":
          removeOverlay("combat");
          removeOverlay("danger");
          refreshScene();
          playCue("Victory");
          break;

        case "AREA_DISCOVERED":
        case "OBJECT_INTERACTED":
          playCue("Discovery");
          break;

        default:
          break;
      }

      return getState();
    }

    function setProfile(value) {
      profile = value;

      intensity =
        value === "Action" ? 0.75 :
        value === "Mystery" ? 0.22 :
        0.42;

      if (started) refreshScene();
    }

    function setLevels(levels) {
      ensureNodes();
      levels = levels || {};

      function clamp(value) {
        return Math.max(0, Math.min(1, Number(value)));
      }

      if (levels.music != null) {
        musicGain.gain.setTargetAtTime(
          clamp(levels.music),
          ctx.currentTime,
          0.1
        );
      }

      if (levels.environment != null) {
        envGain.gain.setTargetAtTime(
          clamp(levels.environment),
          ctx.currentTime,
          0.1
        );
      }

      if (levels.effects != null) {
        fxGain.gain.setTargetAtTime(
          clamp(levels.effects),
          ctx.currentTime,
          0.1
        );
      }
    }

    function setContext(context) {
      updateBaseContext(context || {});
      return getState();
    }

    function getState() {
      return {
        started: started,
        profile: profile,
        scene: currentScene,
        baseContext: {
          scene: baseContext.scene,
          location: baseContext.location
        },
        overlays: Array.from(overlays.entries()).map(function (entry) {
          return {
            key: entry[0],
            type: entry[1].type,
            startedAt: entry[1].startedAt
          };
        }),
        log: log.slice(0, 12)
      };
    }

    return {
      start: start,
      handleEvent: handleEvent,
      setProfile: setProfile,
      setLevels: setLevels,
      setContext: setContext,
      clearOverlays: clearOverlays,
      getState: getState
    };
  }

  root.A3SoundPilotAudio = {
    version: "0.6.0",
    create: create
  };

})(window);
