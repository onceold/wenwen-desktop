class VoicePCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(sampleRate * 60);
    this.offset = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      const slice = channel.subarray(0, this.samples.length - this.offset);
      this.samples.set(slice, this.offset);
      if (this.offset === 0 && slice.length) this.port.postMessage("started");
      this.offset += slice.length;
    }
    return this.offset < this.samples.length;
  }
}
registerProcessor("voice-pcm", VoicePCM);
