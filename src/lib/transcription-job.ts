import { getSpeechModel, type SpeechModelId } from "./speech-models";
import { prepareAudioSamples } from "./audio-preparation";
import { samplesOf, type Excerpt } from "./excerpts";
import { speechSizeProblem } from "./speech-limits";
import { SPEECH_SAMPLE_RATE } from "./speech-windowing";
import type {
  PartialTranscription,
  TranscriptionOutput,
  TranscriptionRequest,
  TranscriptionResponse,
} from "./transcription-protocol";
import { profileSound, type Waveform } from "./waveform";

type TranscriptionJobOptions = {
  source: Blob;
  duration: number;
  /** Only this is wanted of it. All times are those of the excerpt then. */
  excerpt?: Pick<Excerpt, "duration" | "stretches">;
  language: string;
  model: SpeechModelId;
  signal: AbortSignal;
  /** Gets what happens, and whether the model is listening by now. */
  onStatus?: (message: string, isListening?: boolean) => void;
  onPartial?: (part: PartialTranscription) => void;
  onWaveform?: (waveform: Waveform) => void;
};

/** Own one speech worker and its optional, bounded Web Audio fallback. */
export async function runTranscriptionJob({
  source,
  duration,
  excerpt,
  language,
  model,
  signal,
  onStatus,
  onPartial,
  onWaveform,
}: TranscriptionJobOptions): Promise<TranscriptionOutput> {
  signal.throwIfAborted();
  if (!source.size) throw new Error("This source has no readable audio.");
  if (!Number.isFinite(duration) || duration <= 0)
    throw new Error("This source has no readable audio duration.");
  const tooLarge = speechSizeProblem(
    { duration, bytes: source.size },
    excerpt?.duration,
  );
  if (tooLarge) throw new Error(tooLarge);
  if (!language.trim())
    throw new Error("Choose a spoken language before transcribing.");

  // Resolve once: source preflight and any later fallback must use one model.
  const selectedModel = getSpeechModel(model);
  const jobId = crypto.randomUUID();
  const fallbackController = new AbortController();
  const worker = new Worker(
    new URL("../workers/transcribe.ts", import.meta.url),
    { type: "module", name: "cliprune-transcription" },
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
        const all = await prepareAudioSamples(source, {
          duration,
          signal: fallbackController.signal,
          onStage: (message) => {
            if (!settled && !signal.aborted) onStatus?.(message);
          },
        });
        if (settled || signal.aborted) return;
        deliverWaveform(profileSound(all));
        const audio = excerpt
          ? samplesOf(all, excerpt, SPEECH_SAMPLE_RATE)
          : all;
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
                ? `Downloading speech model… ${Math.round(Math.max(0, Math.min(100, progress.progress ?? 0)))}%${progress.isInterrupted ? " · interrupted, trying again" : ""}`
                : "Loading speech model…",
            );
            return;
          }
          case "status":
            nativeStarted = true;
            onStatus?.(data.message, true);
            return;
          case "partial":
            nativeStarted = true;
            onPartial?.(data.part);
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
        ...(excerpt && { excerpt }),
        language,
        model: selectedModel.id,
      });
    } catch (error) {
      fail(error);
    }
  });
}
