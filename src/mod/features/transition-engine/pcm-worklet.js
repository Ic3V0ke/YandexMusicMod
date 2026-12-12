// Copy decoded PCM in small blocks. Musical analysis runs in a worker.
class YavibeTransitionPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.stride = Math.max(1, Math.round(sampleRate / 12000));
    this.rate = sampleRate / this.stride;
    this.length = Math.round(this.rate * .04);
    this.samples = new Float32Array(this.length);
    this.index = 0;
    this.sum = 0;
    this.count = 0;
  }

  process(inputs, outputs) {
    // The branch is pulled independently but must never contribute any signal.
    for (const channel of outputs[0] ?? []) channel.fill(0);
    const [left, right] = inputs[0] ?? [];
    if (!left) return true;
    for (let i = 0; i < left.length; i++) {
      this.sum += right ? (left[i] + right[i]) * .5 : left[i];
      this.count++;
      if (this.count < this.stride) continue;
      this.samples[this.index++] = this.sum / this.stride;
      this.sum = 0;
      this.count = 0;
      if (this.index !== this.length) continue;
      const pcm = this.samples;
      this.samples = new Float32Array(this.length);
      this.index = 0;
      this.port.postMessage({ pcm, rate: this.rate, clock: (currentFrame + i) / sampleRate }, [pcm.buffer]);
    }
    return true;
  }
}

registerProcessor("yavibe-transition-pcm", YavibeTransitionPcm);
