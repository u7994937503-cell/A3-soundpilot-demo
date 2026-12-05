/* A3 SoundPilot Audio Engine 0.4.2
 * Web Audio engine with explicit init; no globals are required by the SDK.
 */
(function (root) {
  "use strict";

  function create(options) {
    options = options || {};
    const Ctx = root.AudioContext || root.webkitAudioContext;
    let ctx = null, master = null, musicGain = null, envGain = null, fxGain = null;
    let started = false, profile = "Adventure", currentScene = "Exploration";
    let intensity = 0.35;
    const log = [];

    function ensureNodes() {
      if (!ctx) {
        if (!Ctx) throw new Error("Web Audio API is not supported by this browser.");
        ctx = new Ctx();
        master = ctx.createGain();
        musicGain = ctx.createGain();
        envGain = ctx.createGain();
        fxGain = ctx.createGain();
        musicGain.connect(master); envGain.connect(master); fxGain.connect(master);
        master.connect(ctx.destination);
        master.gain.value = 0.72;
        musicGain.gain.value = 0.22;
        envGain.gain.value = 0.16;
        fxGain.gain.value = 0.30;
      }
    }

    function tone(freq, duration, volume, type) {
      ensureNodes();
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), ctx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain); gain.connect(fxGain);
      osc.start(); osc.stop(ctx.currentTime + duration + 0.03);
    }

    function setScene(scene) {
      ensureNodes();
      currentScene = scene;
      const t = ctx.currentTime;
      const musicTarget = scene === "Mystery" ? 0.07 :
        scene === "Danger" ? 0.34 : scene === "Victory" ? 0.28 : 0.20;
      const envTarget = scene === "Mystery" ? 0.28 : scene === "Danger" ? 0.13 : 0.16;
      musicGain.gain.cancelScheduledValues(t);
      envGain.gain.cancelScheduledValues(t);
      musicGain.gain.setTargetAtTime(musicTarget * (0.65 + intensity), t, 0.8);
      envGain.gain.setTargetAtTime(envTarget, t, 0.6);
      if (scene === "Discovery") {
        tone(880, 0.55, 0.17, "triangle");
        setTimeout(function () { if (ctx && ctx.state !== "closed") tone(1175, 0.7, 0.13, "sine"); }, 170);
      } else if (scene === "Danger") {
        tone(110, 0.8, 0.18, "sawtooth");
      } else if (scene === "Victory") {
        tone(523, 0.35, 0.16, "triangle");
        setTimeout(function () { if (ctx && ctx.state !== "closed") tone(659, 0.4, 0.15, "triangle"); }, 180);
      }
      log.unshift({ time: new Date().toLocaleTimeString(), scene: scene });
      return { scene: scene, profile: profile };
    }

    async function start() {
      ensureNodes();
      await ctx.resume();
      started = true;
      // Gentle audible bed, with slow modulation to make successful start apparent.
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = "sine"; osc.frequency.value = 110;
      g.gain.value = 0.0001;
      osc.connect(g); g.connect(musicGain); osc.start();
      g.gain.setTargetAtTime(0.045, ctx.currentTime, 0.7);
      osc.frequency.setTargetAtTime(130, ctx.currentTime + 0.2, 2.5);
      setScene("Exploration");
      return true;
    }

    function handleEvent(event) {
      if (!started) throw new Error("Press Start Audio before sending game events.");
      const map = {
        LOCATION_CHANGED: "Exploration",
        PLAYER_MOVED: "Exploration",
        PLAYER_IDLE: "Mystery",
        AREA_DISCOVERED: "Discovery",
        OBJECT_INTERACTED: "Discovery",
        DANGER_DETECTED: "Danger",
        COMBAT_STARTED: "Danger",
        COMBAT_ENDED: "Exploration",
        VICTORY: "Victory"
      };
      return setScene(map[event.type] || "Exploration");
    }

    function setProfile(value) {
      profile = value;
      intensity = value === "Action" ? 0.75 : value === "Mystery" ? 0.22 : 0.42;
      if (started) setScene(currentScene);
    }
    function setLevels(levels) {
      ensureNodes();
      levels = levels || {};
      if (levels.music != null) musicGain.gain.setTargetAtTime(Number(levels.music), ctx.currentTime, 0.1);
      if (levels.environment != null) envGain.gain.setTargetAtTime(Number(levels.environment), ctx.currentTime, 0.1);
      if (levels.effects != null) fxGain.gain.setTargetAtTime(Number(levels.effects), ctx.currentTime, 0.1);
    }
    function getState() {
      return { started, profile, scene: currentScene, log: log.slice(0, 8) };
    }
    return { start, handleEvent, setProfile, setLevels, getState };
  }

  root.A3SoundPilotAudio = { version: "0.4.2", create: create };
})(window);
