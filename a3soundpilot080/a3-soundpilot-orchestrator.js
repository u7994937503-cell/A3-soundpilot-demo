/* A3 SoundPilot Audio Orchestrator 0.7.0 — retained unchanged for 0.8.0 host regression. */
(function (root) {
  "use strict";
  const DEFAULT_POLICY = {
    transitionTime: 0.25,
    baseLevels: {
      Mystery: { music: 0.07, environment: 0.28 },
      Exploration: { music: 0.20, environment: 0.16 },
      Adventure: { music: 0.22, environment: 0.16 },
      Action: { music: 0.28, environment: 0.16 }
    },
    effects: 0.30,
    ducking: {
      combat: { music: 0.72, environment: 0.90, effects: 1.00 },
      danger: { music: 0.48, environment: 0.72, effects: 1.00 }
    }
  };
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function clamp(value) { return Math.max(0, Math.min(1, value)); }
  function create(options) {
    options = options || {};
    const engine = options.engine;
    if (!engine || typeof engine.getState !== "function" || typeof engine.setLevels !== "function" || typeof engine.onStateChange !== "function" || typeof engine.start !== "function" || typeof engine.handleEvent !== "function") throw new Error("Audio Orchestrator requires a 0.7.0-compatible SoundPilot engine.");
    const policy = Object.assign({}, clone(DEFAULT_POLICY), options.policy || {});
    policy.baseLevels = Object.assign({}, clone(DEFAULT_POLICY.baseLevels), options.policy && options.policy.baseLevels || {});
    policy.ducking = Object.assign({}, clone(DEFAULT_POLICY.ducking), options.policy && options.policy.ducking || {});
    let disposed = false, lastMix = null;
    function getDucking(overlays) {
      const keys = overlays.map(item => item.key);
      if (keys.includes("danger")) return { name: "danger", factors: policy.ducking.danger };
      if (keys.includes("combat")) return { name: "combat", factors: policy.ducking.combat };
      return { name: "none", factors: { music: 1, environment: 1, effects: 1 } };
    }
    function calculate(state) {
      const scene = state.scene === "Danger" ? state.baseContext.scene : state.scene;
      const base = policy.baseLevels[scene] || policy.baseLevels.Exploration;
      const intensity = state.profile === "Action" ? 0.75 : state.profile === "Mystery" ? 0.22 : 0.42;
      const duck = getDucking(state.overlays || []);
      return { scene: state.scene, baseScene: state.baseContext.scene, profile: state.profile,
        overlays: (state.overlays || []).map(item => item.key), priority: duck.name,
        levels: { music: clamp(Number(base.music) * (0.65 + intensity) * Number(duck.factors.music)), environment: clamp(Number(base.environment) * Number(duck.factors.environment)), effects: clamp(Number(policy.effects) * Number(duck.factors.effects)) } };
    }
    function sync(state) {
      if (disposed || !state || !state.started) return lastMix;
      const next = calculate(state); engine.setLevels(next.levels, { timeConstant: policy.transitionTime }); lastMix = next; return clone(lastMix);
    }
    const unsubscribe = engine.onStateChange(state => sync(state));
    async function start() { if (disposed) throw new Error("Audio Orchestrator has been disposed."); await engine.start(); sync(engine.getState()); return true; }
    function handleEvent(event) { if (disposed) throw new Error("Audio Orchestrator has been disposed."); const result = engine.handleEvent(event); sync(result); return { ok: true, state: result, mix: getMixState() }; }
    function getMixState() { return lastMix ? clone(lastMix) : calculate(engine.getState()); }
    function dispose() { if (disposed) return; disposed = true; unsubscribe(); }
    return { start, handleEvent, getMixState, dispose };
  }
  root.A3SoundPilotOrchestrator = { version: "0.7.0", create, defaultPolicy: clone(DEFAULT_POLICY) };
})(window);
