import {
  AutoProcessor,
  AutoTokenizer,
  WhisperForConditionalGeneration,
  env,
} from "@huggingface/transformers";
import { isOffline, missingTool } from "../lib/connection";
import {
  getSpeechModel,
  type SpeechModel,
  type SpeechModelId,
} from "../lib/speech-models";
import {
  SPEECH_SAMPLE_RATE,
  speechAudioChunks,
  speechAudioWindows,
  speechWindowCount,
  transcribeSpeechWindows,
  type SpeechAudioChunk,
} from "../lib/speech-windowing";
import { MAX_AUDIO_PREPARATION_SECONDS } from "../lib/audio-preparation";
import type {
  TranscriptionRequest,
  TranscriptionResponse,
} from "../lib/transcription-protocol";

import { SpeechChannel } from "../lib/speech-channel";
import { speechEngineFiles } from "../lib/speech-engine";
import { fitsInMemory, speechSizeProblem } from "../lib/speech-limits";
import { SoundUnsupportedError } from "../lib/open-sound";
import { openSpeechStream, type SpeechStream } from "../lib/speech-stream";
import { createTimeEstimate } from "../lib/time-left";
import { createSoundProfile } from "../lib/waveform";

/** Up to this many windows, counting them says more than a percentage. */
const FEW_WINDOWS = 6;

env.allowLocalModels = false;
const engine = env.backends?.onnx;
if (engine?.wasm && engine.versions?.web)
  engine.wasm.wasmPaths = speechEngineFiles(
    engine.versions.web,
    self.location.origin,
  );

type Transcriber = {
  model: Awaited<
    ReturnType<typeof WhisperForConditionalGeneration.from_pretrained>
  >;
  processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>;
  tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>;
};
let transcriber: Transcriber | undefined;
let loadedModelId: SpeechModelId | undefined;
let busy = false;
let fallback:
  { jobId: string; model: SpeechModelId; language: string } | undefined;
self.onmessage = async (event: MessageEvent<TranscriptionRequest>) => {
  // The owning editor creates one worker per job and terminates it on cancel.
  // Ignore duplicate requests rather than overlapping model initialization/run.
  if (busy) return;
  const request = event.data;
  if (!request || typeof request.jobId !== "string" || !request.jobId) return;
  const { jobId } = request;
  const post = (message: TranscriptionResponse) => self.postMessage(message);
  if (fallback && fallback.jobId !== jobId) return;
  busy = true;
  const controller = new AbortController();
  let stream: SpeechStream | undefined;
  let channel: SpeechChannel<SpeechAudioChunk> | undefined;
  let decode: Promise<void> | undefined;
  let sound: ReturnType<typeof createSoundProfile> | undefined;
  try {
    const selectedModel = getSpeechModel(request.model);
    if (request.type === "load-model") {
      await loadModel(selectedModel, jobId, post);
      post({ type: "model-ready", jobId });
      return;
    }
    const { language } = request;
    if (
      fallback &&
      (fallback.model !== selectedModel.id || fallback.language !== language)
    )
      throw new Error(
        "Transcription settings changed while preparing audio. Start a new transcription.",
      );
    if (transcriber && loadedModelId !== selectedModel.id)
      throw new Error("Start a new transcription to change speech models.");
    if (typeof language !== "string" || !language.trim())
      throw new Error("Choose a spoken language before transcribing.");
    if (request.type === "transcribe-source") {
      if (fallback?.jobId === jobId) return;
      if (!(request.source instanceof Blob) || !request.source.size)
        throw new Error("This source has no readable audio.");
      if (!Number.isFinite(request.duration) || request.duration <= 0)
        throw new Error("This source has no readable audio duration.");
      const size = { duration: request.duration, bytes: request.source.size };
      const tooLarge = speechSizeProblem(size, request.excerpt?.duration);
      if (tooLarge) throw new Error(tooLarge);
      try {
        stream = await openSpeechStream(request.source, {
          duration: request.duration,
          excerpt: request.excerpt,
          signal: controller.signal,
        });
      } catch (error) {
        if (!(error instanceof SoundUnsupportedError)) throw error;
        if (!fitsInMemory(size))
          throw new Error(
            `${error.message} Re-export this video as MP4 with AAC audio to transcribe it.`,
          );
        // Compatibility is a preflight-only choice. Never restart after decoding.
        fallback = { jobId, model: selectedModel.id, language };
        post({ type: "needs-audio", jobId, reason: error.message });
        return;
      }
    } else if (request.type === "transcribe-audio") {
      fallback = undefined;
      if (!(request.audio instanceof Float32Array) || !request.audio.length)
        throw new Error("This source has no readable audio samples.");
      if (
        request.audio.length >
        MAX_AUDIO_PREPARATION_SECONDS * SPEECH_SAMPLE_RATE
      )
        throw new Error(
          "Local transcription supports sources up to 20 minutes. Import captions for a longer recording.",
        );
    } else {
      throw new Error("Unsupported transcription request.");
    }
    const { model, processor, tokenizer } =
      transcriber ?? (await loadModel(selectedModel, jobId, post));
    if (
      !model ||
      !processor ||
      !tokenizer ||
      !("timestamp_begin" in tokenizer) ||
      typeof tokenizer.timestamp_begin !== "number"
    )
      throw new Error("The speech model did not load the expected components.");
    const frames =
      request.type === "transcribe-source"
        ? Math.round((request.excerpt ?? request).duration * SPEECH_SAMPLE_RATE)
        : request.audio.length;
    const total = speechWindowCount(frames);
    let chunks: AsyncIterable<SpeechAudioChunk> | Iterable<SpeechAudioChunk>;
    if (stream) {
      const heard = new SpeechChannel<SpeechAudioChunk>(controller.signal);
      channel = heard;
      // The waveform is about all of a source, or about nothing.
      const isExcerpt = request.type === "transcribe-source" && request.excerpt;
      if (!isExcerpt) sound = createSoundProfile(frames);
      decode = stream.decode((samples, startFrame) => {
        sound?.add(samples, startFrame);
        return heard.write({ samples, startFrame });
      });
      // Observe producer failure immediately, including while inference is busy.
      void decode.then(
        () => heard.finish(),
        (error) => heard.fail(error),
      );
      chunks = heard;
    } else if (request.type === "transcribe-audio") {
      chunks = speechAudioChunks(request.audio);
    } else {
      throw new Error("Native audio preparation did not initialize.");
    }
    const estimate = total > FEW_WINDOWS ? createTimeEstimate(total) : null;
    const report = (completed: number) => {
      const left = estimate && completed && estimate.step(performance.now());
      const progress = estimate
        ? `${Math.floor((completed / total) * 100)}%${left ? ` · ${left}` : ""}`
        : `window ${completed + 1} of ${total}`;
      post({
        type: "status",
        jobId,
        message:
          completed < total
            ? `Transcribing audio on your device… ${progress}`
            : "Finishing transcript…",
      });
    };
    report(0);
    const output = await transcribeSpeechWindows(
      speechAudioWindows(chunks, { signal: controller.signal }),
      {
        model,
        processor,
        tokenizer: {
          timestamp_begin: tokenizer.timestamp_begin,
          all_special_ids: tokenizer.all_special_ids,
          decode: (tokens) => tokenizer.decode(tokens),
        },
      },
      {
        language,
        signal: controller.signal,
        onWindow: report,
        onSegments: (chunks) =>
          post({ type: "partial", jobId, part: { chunks } }),
      },
    );
    await decode;
    if (sound) post({ type: "waveform", jobId, waveform: sound.finish() });
    post({ type: "complete", jobId, output });
  } catch (error) {
    controller.abort(error);
    channel?.fail(error);
    await decode?.catch(() => {});
    post({
      type: "error",
      jobId,
      message: error instanceof Error ? error.message : "Transcription failed.",
    });
  } finally {
    stream?.dispose();
    busy = false;
  }
};

/** Transformers keeps the files in this browser, so they come only once. */
async function loadModel(
  { id, repository, revision }: SpeechModel,
  jobId: string,
  post: (message: TranscriptionResponse) => void,
): Promise<Transcriber> {
  // Transformers 4.3 tokenizer discovery omits loader revision options.
  // This worker owns one model; pin its public URL template too so discovery
  // and browser cache keys use the same immutable snapshot as asset loads.
  env.remotePathTemplate = `{model}/resolve/${revision}/`;
  const options = {
    revision,
    progress_callback: (progress: { status: string; progress?: number }) =>
      post({ type: "progress", jobId, progress }),
  };
  try {
    const model = await WhisperForConditionalGeneration.from_pretrained(
      repository,
      { ...options, dtype: "q8", device: "wasm" },
    );
    try {
      const [processor, tokenizer] = await Promise.all([
        AutoProcessor.from_pretrained(repository, options),
        AutoTokenizer.from_pretrained(repository, options),
      ]);
      transcriber = { model, processor, tokenizer };
      loadedModelId = id;
      return transcriber;
    } catch (error) {
      await model.dispose();
      throw error;
    }
  } catch (error) {
    if (!isOffline()) throw error;
    throw new Error(missingTool("This speech model"), { cause: error });
  }
}
