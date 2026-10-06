import { getSpeechModel, type SpeechModelId } from "./speech-models";
import {
  MAX_AUDIO_PREPARATION_BYTES,
  MAX_AUDIO_PREPARATION_SECONDS,
  prepareAudioSamples,
} from "./audio-preparation";
import type {
  TranscriptionOutput,
  TranscriptionRequest,
  TranscriptionResponse,
} from "./transcription-protocol";
import { buildWaveform, type Waveform } from "./waveform";

type TranscriptionJobOptions = {
  source: Blob;
  duration: number;
  language: string;
  model?: SpeechModelId;
  signal: AbortSignal;
  onStatus?: (message: string) => void;
  onWaveform?: (waveform: Waveform) => void;
};

/** Own one speech worker and its optional, bounded Web Audio fallback. */
export async function runTranscriptionJob({
  source,
  duration,
  language,
  model,
  signal,
  onStatus,
  onWaveform,
}: TranscriptionJobOptions): Promise<TranscriptionOutput> {
  signal.throwIfAborted();
  if (!source.size) throw new Error("This source has no readable audio.");
  if (source.size > MAX_AUDIO_PREPARATION_BYTES)
    throw new Error(
      "Local transcription supports files up to 100 MiB. Use a smaller video or import captions.",
    );
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error("This source has no readable audio duration.");
  if (duration > MAX_AUDIO_PREPARATION_SECONDS)
    throw new Error(
      "Local transcription supports sources up to 20 minutes. Use a shorter video or import captions.",
    );
  if (!language.trim())
    throw new Error("Choose a spoken language before transcribing.");

  // Resolve once: source preflight and any later fallback must use one model.
  const selectedModel = getSpeechModel(model);
  const jobId = crypto.randomUUID();
  const fallbackController = new AbortController();
  const worker = new Worker(
    new URL("../workers/transcribe.ts", import.meta.url),
    { type: "module", name: "openclip-transcription" },
  );
  return new Promise<TranscriptionOutput>((resolve, reject) => {
    let settled = false;
    let fallbackRequested = false;
    let nativeStarted = false;
    let waveformDelivered = false;
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      fallbackController.abort();
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const abort = () => fail(signal.reason);
    const deliverWaveform = (waveform: Waveform) => {
      if (waveformDelivered || settled || signal.aborted) return;
      waveformDelivered = true;
      onWaveform?.(waveform);
    };
    const post = (
      message: TranscriptionRequest,
      transfer: Transferable[] = [],
    ) => {
      if (!settled && !signal.aborted) worker.postMessage(message, transfer);
    };
    const prepareFallback = async () => {
      try {
        const audio = await prepareAudioSamples(source, {
          duration,
          signal: fallbackController.signal,
          onStage: (message) => {
            if (!settled && !signal.aborted) onStatus?.(message);
          },
        });
        if (settled || signal.aborted) return;
        deliverWaveform(buildWaveform(audio));
        post(
          {
            type: "transcribe-audio",
            jobId,
            audio,
            language,
            model: selectedModel.id,
          },
          [audio.buffer as ArrayBuffer],
        );
      } catch (error) {
        fail(error);
      }
    };

    worker.onmessage = (event: MessageEvent<TranscriptionResponse>) => {
      if (settled || signal.aborted || event.data?.jobId !== jobId) return;
      const data = event.data;
      try {
        switch (data.type) {
          case "needs-audio":
            // Unsupported codecs can use Web Audio only before native work
            // begins. A runtime error must never silently run recognition twice.
            if (fallbackRequested) return;
            if (nativeStarted)
              throw new Error(
                "The audio decoder requested fallback after starting.",
              );
            fallbackRequested = true;
            void prepareFallback();
            return;
          case "progress": {
            nativeStarted = true;
            const progress = data.progress;
            onStatus?.(
              progress.status === "progress"
                ? `Downloading speech model… ${Math.round(Math.max(0, Math.min(100, progress.progress ?? 0)))}%`
                : "Loading speech model…",
            );
            return;
          }
          case "status":
            nativeStarted = true;
            onStatus?.(data.message);
            return;
          case "waveform":
            nativeStarted = true;
            deliverWaveform(data.waveform);
            return;
          case "complete":
            settled = true;
            cleanup();
            resolve(data.output);
            return;
          case "error":
            fail(new Error(`Transcription failed: ${data.message}`));
        }
      } catch (error) {
        fail(error);
      }
    };
    worker.onerror = () =>
      fail(
        new Error(
          "The speech model could not load. Check your connection or import an SRT file.",
        ),
      );
    worker.onmessageerror = () =>
      fail(
        new Error(
          "Could not read the generated transcript. Try transcribing again.",
        ),
      );
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    try {
      post({
        type: "transcribe-source",
        jobId,
        source,
        duration,
        language,
        model: selectedModel.id,
      });
    } catch (error) {
      fail(error);
    }
  });
}
