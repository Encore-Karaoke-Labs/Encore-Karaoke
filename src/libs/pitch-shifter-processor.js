const WINDOW_SIZE = 4096;
const TABLE_SIZE = 4096;

const COS_TABLE = (() => {
  const table = new Float32Array(TABLE_SIZE);
  const twoPiOverSize = (2 * Math.PI) / TABLE_SIZE;
  for (let i = 0; i < TABLE_SIZE; i++) table[i] = Math.cos(i * twoPiOverSize);
  return table;
})();

/**
 * Linear-interpolated cosine lookup in [0, 1).
 * @param {number} phase - Phase in [0, 1).
 * @returns {number} Cosine of phase * 2 * PI.
 */
function cosLut(phase) {
  const idx = phase * TABLE_SIZE;
  const i = idx | 0;
  const frac = idx - i;
  const c0 = COS_TABLE[i];
  const c1 = COS_TABLE[(i + 1) & (TABLE_SIZE - 1)];
  return c0 + (c1 - c0) * frac;
}

class PitchShifterProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "pitchFactor",
        defaultValue: 1.0,
        minValue: 0.25,
        maxValue: 4.0,
        automationRate: "k-rate",
      },
    ];
  }

  constructor() {
    super();
    this.bufferSize = 8192;
    this.bufferMask = this.bufferSize - 1;
    this.delayBuffer = [
      new Float32Array(this.bufferSize),
      new Float32Array(this.bufferSize),
    ];
    this.writeIndex = 0;
    this.phase = 0.0;

    const latencySamples = WINDOW_SIZE / 2;
    this.port.postMessage({
      type: "pitch-shifter-latency",
      samples: latencySamples,
      seconds: latencySamples / sampleRate,
    });
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0) return true;

    const pitchFactor = parameters.pitchFactor[0];
    const numChannels = Math.min(input.length, output.length);

    if (pitchFactor === 1.0) {
      for (let c = 0; c < numChannels; c++) {
        if (input[c] && output[c]) output[c].set(input[c]);
      }
      return true;
    }

    const windowSize = WINDOW_SIZE;
    const phaseIncrement = (1.0 - pitchFactor) / windowSize;
    const bufferSize = this.bufferSize;
    const bufferMask = this.bufferMask;

    for (let i = 0; i < input[0].length; i++) {
      for (let c = 0; c < numChannels; c++) {
        this.delayBuffer[c][this.writeIndex] = input[c][i];
      }

      const offset1 = this.phase * windowSize;
      const phase2 = this.phase + 0.5;
      const phase2Wrapped = phase2 >= 1.0 ? phase2 - 1.0 : phase2;
      const offset2 = phase2Wrapped * windowSize;

      const gain1 = 0.5 - 0.5 * cosLut(this.phase);
      const gain2 = 0.5 - 0.5 * cosLut(phase2Wrapped);

      const readIdx1 =
        (this.writeIndex - (offset1 | 0) + bufferSize) & bufferMask;
      const readIdx2 =
        (this.writeIndex - (offset2 | 0) + bufferSize) & bufferMask;

      for (let c = 0; c < numChannels; c++) {
        output[c][i] =
          this.delayBuffer[c][readIdx1] * gain1 +
          this.delayBuffer[c][readIdx2] * gain2;
      }

      this.writeIndex = (this.writeIndex + 1) & bufferMask;
      this.phase += phaseIncrement;
      if (this.phase >= 1.0) this.phase -= 1.0;
      else if (this.phase < 0.0) this.phase += 1.0;
    }

    return true;
  }
}

registerProcessor("pitch-shifter-processor", PitchShifterProcessor);
