/* A3 SoundPilot 0.8.1 candidate — Source Provider Registry + Loop Source Manager.
 * Runtime-neutral orchestration layer; requires an Engine Voice Host adapter.
 */
(function (root) {
  "use strict";
  function fail(message) { throw new Error("A3 SoundPilot Source Manager: " + message); }
  function finiteGain(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 1) fail("gain must be finite and within 0..1");
    return n;
  }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function stable(value) {
    if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
    if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + stable(value[k])).join(",") + "}";
    return JSON.stringify(value);
  }

  function createRegistry() {
    const providers = new Map();
    return {
      register(provider) {
        if (!provider || typeof provider.id !== "string" || !provider.id.trim()) fail("provider id is required");
        if (typeof provider.canResolve !== "function" || typeof provider.resolve !== "function") fail("provider must implement canResolve() and resolve()");
        if (providers.has(provider.id)) fail("provider already registered: " + provider.id);
        providers.set(provider.id, provider);
        return function unregister() { if (providers.get(provider.id) === provider) providers.delete(provider.id); };
      },
      get(providerId) { return providers.get(providerId) || null; },
      resolve(providerId, sourceKey, context) {
        const provider = providers.get(providerId);
        if (!provider) fail("unknown provider: " + providerId);
        if (!provider.canResolve(sourceKey, context)) fail("provider '" + providerId + "' cannot resolve '" + sourceKey + "'");
        const resolved = provider.resolve(sourceKey, context);
        if (!resolved || !resolved.definition || typeof resolved.definition !== "object") fail("provider returned an invalid definition for '" + sourceKey + "'");
        return clone(resolved);
      },
      list() { return Array.from(providers.keys()); }
    };
  }

  function create(options) {
    options = options || {};
    const host = options.voiceHost;
    const registry = options.registry;
    if (!host || typeof host.createVoice !== "function") fail("voiceHost.createVoice() is required");
    if (!registry || typeof registry.resolve !== "function") fail("a Source Provider Registry is required");
    const active = new Map();
    let lastFingerprint = null, disposed = false;

    function normalizePlan(plan) {
      if (!plan || typeof plan !== "object" || !Array.isArray(plan.sources)) fail("plan.sources must be an array");
      const context = plan.context && typeof plan.context === "object" ? clone(plan.context) : {};
      const seen = new Set();
      const sources = plan.sources.map(source => {
        if (!source || typeof source !== "object") fail("each source must be an object");
        const id = typeof source.id === "string" ? source.id.trim() : "";
        if (!id) fail("source id must be a non-empty string");
        if (seen.has(id)) fail("duplicate source id in plan: " + id);
        seen.add(id);
        if (source.kind && source.kind !== "loop") fail("only loop sources are supported in this increment; one-shots are deferred");
        if (typeof source.providerId !== "string" || !source.providerId) fail("providerId is required for " + id);
        if (typeof source.sourceKey !== "string" || !source.sourceKey) fail("sourceKey is required for " + id);
        if (!["music", "environment", "effects"].includes(source.channel)) fail("invalid channel for " + id);
        return { id, providerId: source.providerId, sourceKey: source.sourceKey, channel: source.channel,
          gain: finiteGain(source.gain == null ? 1 : source.gain), fadeInMs: source.fadeInMs, fadeMs: source.fadeMs,
          fadeOutMs: source.fadeOutMs, kind: "loop" };
      });
      return { context, sources };
    }

    function applyPlan(rawPlan) {
      if (disposed) fail("manager has been disposed");
      const plan = normalizePlan(rawPlan);
      const fingerprint = stable(plan);
      if (fingerprint === lastFingerprint) return { changed: false, activeCount: active.size };

      // Resolve and validate every provider result before mutating live voices.
      const resolved = plan.sources.map(source => {
        const providerResult = registry.resolve(source.providerId, source.sourceKey, plan.context);
        return { source, definition: providerResult.definition };
      });
      const staged = new Map();
      try {
        resolved.forEach(item => {
          if (active.has(item.source.id)) return;
          const voice = host.createVoice({ id: item.source.id, channel: item.source.channel, definition: item.definition, gain: item.source.gain });
          staged.set(item.source.id, { voice, source: item.source, definition: item.definition });
        });
      } catch (error) {
        staged.forEach(item => { try { item.voice.dispose(); } catch (_) {} });
        throw error;
      }

      // All new voices exist. Apply gain updates/start them, then retire removed voices.
      const nextIds = new Set(plan.sources.map(s => s.id));
      resolved.forEach(item => {
        const entry = active.get(item.source.id) || staged.get(item.source.id);
        if (active.has(item.source.id)) {
          const prior = active.get(item.source.id);
          if (prior.source.channel !== item.source.channel || stable(prior.definition) !== stable(item.definition)) {
            prior.voice.stop({ fadeOutMs: item.source.fadeOutMs });
            active.delete(item.source.id);
            const replacement = host.createVoice({ id: item.source.id, channel: item.source.channel, definition: item.definition, gain: item.source.gain });
            staged.set(item.source.id, { voice: replacement, source: item.source, definition: item.definition });
          } else {
            entry.voice.setGain(item.source.gain, { fadeMs: item.source.fadeMs });
            entry.source = item.source;
          }
        }
      });
      staged.forEach((entry, id) => {
        entry.voice.start({ fadeInMs: entry.source.fadeInMs });
        active.set(id, entry);
      });
      Array.from(active.keys()).forEach(id => {
        if (!nextIds.has(id)) {
          const entry = active.get(id);
          entry.voice.stop({ fadeOutMs: entry.source.fadeOutMs });
          active.delete(id);
        }
      });
      lastFingerprint = fingerprint;
      return { changed: true, activeCount: active.size };
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      active.forEach(entry => { try { entry.voice.stop({ fadeOutMs: entry.source.fadeOutMs }); } catch (_) { try { entry.voice.dispose(); } catch (__) {} } });
      active.clear();
      lastFingerprint = null;
    }
    return { applyPlan, getActiveSourceIds() { return Array.from(active.keys()); }, get activeCount() { return active.size; }, dispose };
  }

  root.A3SoundPilotSourceManager = { version: "0.8.1-candidate", createRegistry, create };
})(typeof window !== "undefined" ? window : globalThis);
