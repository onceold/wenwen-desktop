const path = require("node:path");
const { modelDir } = require("./model-path.cjs");
process.once("message", ({ samples }) => {
  try {
    const { OfflineRecognizer } = require("sherpa-onnx-node");
    const dir = modelDir();
    const recognizer = new OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        paraformer: { model: path.join(dir, "model.int8.onnx") },
        tokens: path.join(dir, "tokens.txt"),
        numThreads: 2,
        provider: "cpu",
        debug: 0,
      },
      decodingMethod: "greedy_search",
    });
    const stream = recognizer.createStream();
    stream.acceptWaveform({
      sampleRate: 16000,
      samples: Float32Array.from(samples, (value) => value / 32768),
    });
    recognizer.decode(stream);
    process.send({ text: recognizer.getResult(stream).text }, () =>
      process.exit(0),
    );
  } catch {
    process.exit(1);
  }
});
