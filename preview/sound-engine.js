/**
 * A3 SoundPilot — reusable audio engine
 *
 * First extraction from the Ocean in Motion prototype.
 * Browser-native Web Audio only; no external assets or dependencies.
 *
 * API:
 *   const engine = new SoundPilotEngine();
 *   await engine.start();
 *   engine.setEnvironment("underwater");
 *   engine.setLayers({ depth: 66, current: 48, life: 30 });
 *   await engine.stop();
 *   engine.dispose();
 */

const ENVIRONMENTS = {
  surface: {
    items: [["wave", 62], ["wind", 38], ["birds", 24]],
  },
  coast: {
    items: [["shore", 58], ["breeze", 35], ["life", 22]],
  },
  underwater: {
    items: [["depth", 66], ["current", 48], ["life", 30]],
  },
};

export class SoundPilotEngine {
  constructor({ masterVolume = 0.78 } = {}) {
    this.masterVolume = masterVolume;
    this.context = null;
    this.master = null;
    this.nodes = [];
    this.environment = "surface";
    this.layers = {};
    this.stopTimer = null;
    this.stopResolve = null;
    this.lifeLfoDepth = null;
    this.lifeLfoFastDepthA = null;
    this.lifeLfoFastDepthB = null;
    this.disposed = false;
  }

  async start() {
    if (this.disposed) throw new Error("SoundPilotEngine has been disposed.");
    this._cancelStopTimer();
    if (!this.context) this._createAudioGraph();
    await this.context.resume();
    await this._ensureBirdAssets();
    this.master.gain.setTargetAtTime(
      this.masterVolume,
      this.context.currentTime,
      0.35,
    );
    this.applyMix();
  }

  setEnvironment(name) {
    if (!ENVIRONMENTS[name]) throw new Error(`Unknown environment: ${name}`);
    this.environment = name;
    this.layers = Object.fromEntries(ENVIRONMENTS[name].items);
    this.applyMix();
  }

  setLayers(values = {}) {
    const defaults = Object.fromEntries(ENVIRONMENTS[this.environment].items);
    this.layers = { ...defaults, ...this.layers, ...values };
    this.applyMix();
  }

  applyMix() {
    if (!this.context) return;
    const values = {};
    for (const [key, initial] of ENVIRONMENTS[this.environment].items) {
      const raw = this.layers[key] ?? initial;
      const numeric = Number(raw);
      const safeValue = Number.isFinite(numeric) ? numeric : initial;
      values[key] = Math.max(0, Math.min(100, safeValue)) / 100;
    }

    const time = this.context.currentTime;
    const life = values.life ?? 0;
    for (const node of this.nodes) {
      let amount = 0;
      if (this.environment === "surface") {
        if (node.key === "pink-900") amount = values.wave * 0.20;
        if (node.key === "brown-180") amount = values.wind * 0.13;
        // Authentic field recordings remain a separate, adjustable Birds layer.
        if (node.key === "bird-song") amount = values.birds * 0.19;
        if (node.key === "gull-calls") amount = values.birds * 0.09;
      } else if (this.environment === "coast") {
        if (node.key === "pink-900") amount = values.shore * 0.22;
        if (node.key === "brown-180") amount = values.breeze * 0.12;
        if (node.key === "pink-2600") amount = life * 0.065;
        if (node.key === "tone-226") amount = life * 0.022;
      } else {
        if (node.key === "brown-180") amount = values.depth * 0.20;
        if (node.key === "pink-900") amount = values.current * 0.12;
        if (node.key === "pink-2600") amount = life * 0.045;
        if (node.key === "tone-118") amount = values.depth * 0.032;
        if (node.key === "tone-174") amount = values.current * 0.022;
        if (node.key === "pulse") amount = life * 0.025;
      }
      if (node.gain) {
        node.gain.gain.setTargetAtTime(
          node.key === "pulse" ? life * 0.025 : amount,
          time,
          0.25,
        );
      }
    }

    if (this.lifeLfoDepth) {
      this.lifeLfoDepth.gain.setTargetAtTime(life * 0.018, time, 0.35);
    }
    if (this.lifeLfoFastDepthA) {
      this.lifeLfoFastDepthA.gain.setTargetAtTime(life * 0.005, time, 0.22);
    }
    if (this.lifeLfoFastDepthB) {
      this.lifeLfoFastDepthB.gain.setTargetAtTime(life * 0.0038, time, 0.28);
    }
  }

  async stop() {
    if (!this.context) return;
    const closingContext = this.context;
    const time = closingContext.currentTime;
    this.master.gain.setTargetAtTime(0, time, 0.2);

    this._cancelStopTimer();
    await new Promise((resolve) => {
      this.stopResolve = resolve;
      this.stopTimer = setTimeout(async () => {
        if (this.context === closingContext) {
          await closingContext.close();
          this.context = null;
          this.master = null;
          this.nodes = [];
          this.birdAssetsLoaded = false;
          this.birdAssetsLoading = null;
          this.birdRecordingsAvailable = 0;
          this.lifeLfoDepth = null;
          this.lifeLfoFastDepthA = null;
          this.lifeLfoFastDepthB = null;
        }
        this.stopTimer = null;
        this.stopResolve = null;
        resolve();
      }, 350);
    });
  }

  _cancelStopTimer() {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.stopResolve) {
      const resolve = this.stopResolve;
      this.stopResolve = null;
      resolve();
    }
  }

  dispose() {
    this.disposed = true;
    this._cancelStopTimer();
    if (this.context) {
      const context = this.context;
      this.context = null;
      context.close();
    }
    this.master = null;
    this.nodes = [];
    this.lifeLfoDepth = null;
    this.lifeLfoFastDepthA = null;
    this.lifeLfoFastDepthB = null;
  }

  _createAudioGraph() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Web Audio is not supported in this browser.");

    this.context = new AudioContextClass();
    this.master = this.context.createGain();
    this.master.gain.value = this.masterVolume;
    this.master.connect(this.context.destination);

    this._makeNoise("pink", 900);
    this._makeNoise("brown", 180);
    this._makeNoise("pink", 2600);
    this._makeTone(118);
    this._makeTone(174);
    this._makeTone(226);
    this._makeTone(310);

    const pulse = this._makeTone(72);
    pulse.gain.value = 0;

    const slow = this.context.createOscillator();
    slow.type = "sine";
    slow.frequency.value = 0.17;
    this.lifeLfoDepth = this.context.createGain();
    this.lifeLfoDepth.gain.value = 0;
    slow.connect(this.lifeLfoDepth).connect(pulse.gain);
    slow.start();

    const fastA = this.context.createOscillator();
    fastA.type = "sine";
    fastA.frequency.value = 0.71;
    this.lifeLfoFastDepthA = this.context.createGain();
    this.lifeLfoFastDepthA.gain.value = 0;
    fastA.connect(this.lifeLfoFastDepthA).connect(pulse.gain);
    fastA.start(this.context.currentTime + 0.19);

    const fastB = this.context.createOscillator();
    fastB.type = "sine";
    fastB.frequency.value = 1.09;
    this.lifeLfoFastDepthB = this.context.createGain();
    this.lifeLfoFastDepthB.gain.value = 0;
    fastB.connect(this.lifeLfoFastDepthB).connect(pulse.gain);
    fastB.start(this.context.currentTime + 0.63);

    this.nodes.push({ pulse: true, gain: pulse, key: "pulse" });
  }

  _makeNoise(type, frequency) {
    const context = this.context;
    const buffer = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;

    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = type === "brown"
        ? (last + 0.02 * white) / 1.02
        : type === "pink"
          ? last * 0.96 + white * 0.04
          : white;
      data[i] = last * (type === "brown" ? 3.5 : type === "pink" ? 2.5 : 0.7);
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = frequency;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    this.nodes.push({ source, filter, gain, key: `${type}-${frequency}` });
    return gain;
  }

  async _ensureBirdAssets() {
    if (this.birdAssetsLoaded) return this.birdRecordingsAvailable || 0;
    if (this.birdAssetsLoading) return this.birdAssetsLoading;

    const recordings = [
      {
        key: "bird-song",
        url: "https://upload.wikimedia.org/wikipedia/commons/transcoded/4/42/Bird_singing.ogg/Bird_singing.ogg.mp3",
      },
      {
        key: "gull-calls",
        url: "https://upload.wikimedia.org/wikipedia/commons/transcoded/4/43/Gull_1.ogg/Gull_1.ogg.mp3",
      },
    ];

    this.birdAssetsLoading = Promise.all(recordings.map(async ({ key, url }) => {
      try {
        const response = await fetch(url, { mode: "cors", credentials: "omit" });
        if (!response.ok) throw new Error(`Bird recording request failed (${response.status}).`);
        const encoded = await response.arrayBuffer();
        const buffer = await this.context.decodeAudioData(encoded);
        this._makeRecordedBirdLayer(key, buffer);
        return true;
      } catch (error) {
        this.birdAssetErrors = [...(this.birdAssetErrors || []), `${key}: ${error.message}`];
        return false;
      }
    })).then((results) => {
      this.birdAssetsLoaded = true;
      this.birdAssetsLoading = null;
      this.birdRecordingsAvailable = results.filter(Boolean).length;
      return this.birdRecordingsAvailable;
    });

    return this.birdAssetsLoading;
  }

  _makeRecordedBirdLayer(key, buffer) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(this.master);
    // Offset the recordings so their calls do not begin in unison.
    source.start(0, Math.random() * Math.max(0, buffer.duration - 0.5));
    this.nodes.push({ source, gain, key });
    return gain;
  }

  _makeTone(frequency) {
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.value = 0;
    oscillator.connect(gain).connect(this.master);
    oscillator.start();
    this.nodes.push({ oscillator, gain, key: `tone-${frequency}` });
    return gain;
  }
}

export { ENVIRONMENTS as SOUND_PILOT_ENVIRONMENTS };
