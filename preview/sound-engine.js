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
        // Birds use their own pitched, looping call pattern instead of filtered noise.
        if (node.key === "bird-calls") amount = values.birds * 0.32;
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
    this._makeBirdCalls();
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

  _makeBirdCalls() {
    const context = this.context;
    const duration = 8;
    const frameCount = Math.floor(duration * context.sampleRate);
    const buffer = context.createBuffer(1, frameCount, context.sampleRate);
    const samples = buffer.getChannelData(0);

    // Build a soft, irregular chorus of short upward and downward chirps.
    // The buffer is synthesized locally, so no external audio file is needed.
    for (let group = 0; group < 11; group++) {
      const groupStart = 0.16 + group * 0.69 + Math.random() * 0.12;
      const noteCount = 2 + Math.floor(Math.random() * 3);
      for (let note = 0; note < noteCount; note++) {
        const startTime = groupStart + note * (0.105 + Math.random() * 0.045);
        const noteDuration = 0.065 + Math.random() * 0.045;
        const startFrequency = 2250 + Math.random() * 1050;
        const direction = Math.random() > 0.38 ? 1 : -1;
        const endFrequency = startFrequency + direction * (420 + Math.random() * 760);
        const startFrame = Math.floor(startTime * context.sampleRate);
        const noteFrames = Math.floor(noteDuration * context.sampleRate);

        for (let frame = 0; frame < noteFrames && startFrame + frame < frameCount; frame++) {
          const progress = frame / noteFrames;
          const time = frame / context.sampleRate;
          const frequencySlope = (endFrequency - startFrequency) / noteDuration;
          const phase = 2 * Math.PI * (
            startFrequency * time + 0.5 * frequencySlope * time * time
          );
          const attack = Math.min(1, time / 0.009);
          const release = Math.min(1, (noteDuration - time) / 0.018);
          const envelope = attack * release * Math.exp(-1.55 * progress);
          const chirp = Math.sin(phase) + 0.18 * Math.sin(phase * 2.01);
          samples[startFrame + frame] += chirp * envelope * 0.42;
        }
      }
    }

    let peak = 0;
    for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
    if (peak > 0.68) {
      const scale = 0.68 / peak;
      for (let i = 0; i < samples.length; i++) samples[i] *= scale;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const highpass = context.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 1450;
    const lowpass = context.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 5600;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(highpass).connect(lowpass).connect(gain).connect(this.master);
    source.start();
    this.nodes.push({ source, highpass, lowpass, gain, key: "bird-calls" });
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
