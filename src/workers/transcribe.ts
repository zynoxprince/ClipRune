import { pipeline, env } from "@huggingface/transformers";
env.allowLocalModels = false;
let transcriber:
  | Awaited<ReturnType<typeof pipeline<"automatic-speech-recognition">>>
  | undefined;
self.onmessage = async (
  event: MessageEvent<{ audio: Float32Array; language: string }>,
) => {
  try {
    if (!transcriber)
      transcriber = await pipeline(
        "automatic-speech-recognition",
        "onnx-community/whisper-tiny",
        {
          dtype: "q8",
          device: "wasm",
          progress_callback: (progress) =>
            self.postMessage({ type: "progress", progress }),
        },
      );
    self.postMessage({
      type: "status",
      message: "Transcribing audio on your device…",
    });
    const output = await transcriber(event.data.audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      language: event.data.language || undefined,
      task: "transcribe",
    });
    self.postMessage({ type: "complete", output });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Transcription failed.",
    });
  }
};
