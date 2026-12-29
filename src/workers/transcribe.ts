import {
  AutoProcessor,
  AutoTokenizer,
  WhisperForConditionalGeneration,
  env,
} from "@huggingface/transformers";
import { isOffline, missingTool } from "../lib/connection";
import { getModelFiles } from "../lib/model-files";
import { recognizeSpeech } from "../lib/recognize-speech";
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
  TranscriptionOutput,
  TranscriptionRequest,
  TranscriptionResponse,
} from "../lib/transcription-protocol";

import { SpeechChannel } from "../lib/speech-channel";
import { speechEngineFiles } from "../lib/speech-engine";
import { fitsInMemory, speechSizeProblem } from "../lib/speech-limits";
import { SoundUnsupportedError } from "../lib/open-sound";
import { openSpeechStream, type SpeechStream } from "../lib/speech-stream";
import { createTimeEstimate, followShare } from "../lib/time-left";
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

/** Tells the editor about a job. */
type Tell = (message: DistributiveOmit<TranscriptionResponse, "jobId">) => void;
type DistributiveOmit<T, K extends string> = T extends unknown
  ? Omit<T, K>
  : never;
/** Understands a sound of that many samples. */
type Understand = (
  sound: AsyncIterable<SpeechAudioChunk> | Iterable<SpeechAudioChunk>,
  frames: number,
  signal: AbortSignal,
) => Promise<TranscriptionOutput>;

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
  const tell: Tell = (message) => self.postMessage({ ...message, jobId });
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
      if (isWhisper(selectedModel)) await loadWhisper(selectedModel, tell);
      else await bringModel(selectedModel, tell);
      tell({ type: "model-ready" });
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
        tell({ type: "needs-audio", reason: error.message });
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
    const understand = isWhisper(selectedModel)
      ? await prepareWhisper(selectedModel, language, tell)
      : await prepareRecognizer(selectedModel, language, tell);
    const frames =
      request.type === "transcribe-source"
        ? Math.round((request.excerpt ?? request).duration * SPEECH_SAMPLE_RATE)
        : request.audio.length;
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
    const output = await understand(chunks, frames, controller.signal);
    await decode;
    if (sound) tell({ type: "waveform", waveform: sound.finish() });
    tell({ type: "complete", output });
  } catch (error) {
    controller.abort(error);
    channel?.fail(error);
    await decode?.catch(() => {});
    tell({
      type: "error",
      message: error instanceof Error ? error.message : "Transcription failed.",
    });
  } finally {
    stream?.dispose();
    busy = false;
  }
};

const isWhisper = ({ id }: SpeechModel) => id === "base" || id === "tiny";
const LISTENING = "Listening…";
const FINISHING = "Finishing transcript…";

async function prepareWhisper(
  selected: SpeechModel,
  language: string,
  tell: Tell,
): Promise<Understand> {
  const { model, processor, tokenizer } =
    transcriber ?? (await loadWhisper(selected, tell));
  if (
    !model ||
    !processor ||
    !tokenizer ||
    !("timestamp_begin" in tokenizer) ||
    typeof tokenizer.timestamp_begin !== "number"
  )
    throw new Error("The speech model did not load the expected components.");
  const { timestamp_begin } = tokenizer;
  return (sound, frames, signal) => {
    const total = speechWindowCount(frames);
    const estimate = total > FEW_WINDOWS ? createTimeEstimate(total) : null;
    const report = (completed: number) => {
      const left = estimate && completed && estimate.step(performance.now());
      const progress = estimate
        ? `${Math.floor((completed / total) * 100)}%${left ? ` · ${left}` : ""}`
        : `window ${completed + 1} of ${total}`;
      tell({
        type: "status",
        message: completed < total ? `${LISTENING} ${progress}` : FINISHING,
      });
    };
    report(0);
    return transcribeSpeechWindows(
      speechAudioWindows(sound, { signal }),
      {
        model,
        processor,
        tokenizer: {
          timestamp_begin,
          all_special_ids: tokenizer.all_special_ids,
          decode: (tokens) => tokenizer.decode(tokens),
        },
      },
      {
        language,
        signal,
        onWindow: report,
        onSegments: (chunks) => tell({ type: "partial", part: { chunks } }),
      },
    );
  };
}

/** Gets the files of any other model, which stay in this browser as well. */
async function bringModel(model: SpeechModel, tell: Tell) {
  let last = -1;
  let waits = false;
  try {
    return await getModelFiles(model, (loaded, isInterrupted = false) => {
      const progress = Math.floor((loaded / model.modelDownloadBytes) * 100);
      if (progress === last && isInterrupted === waits) return;
      last = progress;
      waits = isInterrupted;
      tell({
        type: "progress",
        progress: {
          ...{ status: "progress", file: model.id, loaded, progress },
          ...(isInterrupted && { isInterrupted }),
        },
      });
    });
  } catch (error) {
    if (!isOffline()) throw error;
    throw new Error(missingTool("This speech model"), { cause: error });
  }
}

async function prepareRecognizer(
  model: SpeechModel,
  language: string,
  tell: Tell,
): Promise<Understand> {
  const files = await bringModel(model, tell);
  tell({ type: "progress", progress: { status: "loading" } });
  const { openRecognizer } = await import("../lib/speech-recognizer");
  const recognizer = await openRecognizer(model, files, language).catch(
    (error) => {
      if (!isShortOfMemory(error)) throw error;
      throw new Error(
        `This device has too little free memory for ${model.label}. Close other tabs, or choose a lighter speech model.`,
        { cause: error },
      );
    },
  );
  return (sound, frames, signal) => {
    const timeLeft = followShare();
    const report = (heard: number) => {
      const share = heard / frames;
      const left = timeLeft(share);
      const progress = `${Math.floor(share * 100)}%${left ? ` · ${left}` : ""}`;
      tell({
        type: "status",
        message: share < 1 ? `${LISTENING} ${progress}` : FINISHING,
      });
    };
    report(0);
    return recognizeSpeech(sound, recognizer, {
      timesWords: model.timesWords,
      signal,
      onHeard: report,
      onPartial: (part) => tell({ type: "partial", part }),
    });
  };
}
/** Browsers and the engine say so in many ways. */
const isShortOfMemory = (error: unknown) =>
  error instanceof RangeError || /memory|alloc/i.test(String(error));

/** Transformers keeps the files in this browser, so they come only once. */
async function loadWhisper(
  { id, repository, revision }: SpeechModel,
  tell: Tell,
): Promise<Transcriber> {
  // Transformers 4.3 tokenizer discovery omits loader revision options.
  // This worker owns one model; pin its public URL template too so discovery
  // and browser cache keys use the same immutable snapshot as asset loads.
  env.remotePathTemplate = `{model}/resolve/${revision}/`;
  const options = {
    revision,
    progress_callback: (progress: { status: string; progress?: number }) =>
      tell({ type: "progress", progress }),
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
