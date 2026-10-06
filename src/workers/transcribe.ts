import {
  AutoProcessor,
  AutoTokenizer,
  WhisperForConditionalGeneration,
  env,
} from "@huggingface/transformers";
import { getSpeechModel, type SpeechModelId } from "../lib/speech-models";
import {
  SPEECH_SAMPLE_RATE,
  speechAudioChunks,
  speechAudioWindows,
  speechWindowCount,
  transcribeSpeechWindows,
  type SpeechAudioChunk,
} from "../lib/speech-windowing";
import {
  MAX_AUDIO_PREPARATION_BYTES,
  MAX_AUDIO_PREPARATION_SECONDS,
} from "../lib/audio-preparation";
import type {
  TranscriptionRequest,
  TranscriptionResponse,
} from "../lib/transcription-protocol";

import {
  openNativeAudioSource,
  NativeAudioUnsupportedError,
  type NativeAudioSource,
} from "../lib/native-audio-source";
import { Mono16kResampler } from "../lib/audio-resampler";
import { SpeechChannel } from "../lib/speech-channel";
import { createWaveformAccumulator } from "../lib/waveform";

env.allowLocalModels = false;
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
  const { jobId, language } = request;
  const post = (message: TranscriptionResponse) => self.postMessage(message);
  if (fallback && fallback.jobId !== jobId) return;
  busy = true;
  const controller = new AbortController();
  let source: NativeAudioSource | undefined;
  let channel: SpeechChannel<SpeechAudioChunk> | undefined;
  let decode: Promise<void> | undefined;
  let waveform: ReturnType<typeof createWaveformAccumulator> | undefined;
  try {
    const selectedModel = getSpeechModel(request.model);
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
      if (request.source.size > MAX_AUDIO_PREPARATION_BYTES)
        throw new Error("Local transcription supports files up to 100 MiB.");
      if (!Number.isFinite(request.duration) || request.duration <= 0)
        throw new Error("This source has no readable audio duration.");
      if (request.duration > MAX_AUDIO_PREPARATION_SECONDS)
        throw new Error(
          "Local transcription supports sources up to 20 minutes.",
        );
      try {
        source = await openNativeAudioSource(request.source, {
          duration: request.duration,
          signal: controller.signal,
        });
      } catch (error) {
        if (!(error instanceof NativeAudioUnsupportedError)) throw error;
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
    if (!transcriber) {
      // Transformers 4.3 tokenizer discovery omits loader revision options.
      // This worker owns one model; pin its public URL template too so discovery
      // and browser cache keys use the same immutable snapshot as asset loads.
      env.remotePathTemplate = `{model}/resolve/${selectedModel.revision}/`;
      const options = {
        revision: selectedModel.revision,
        progress_callback: (progress: { status: string; progress?: number }) =>
          post({ type: "progress", jobId, progress }),
      };
      const model = await WhisperForConditionalGeneration.from_pretrained(
        selectedModel.repository,
        { ...options, dtype: "q8", device: "wasm" },
      );
      try {
        const [processor, tokenizer] = await Promise.all([
          AutoProcessor.from_pretrained(selectedModel.repository, options),
          AutoTokenizer.from_pretrained(selectedModel.repository, options),
        ]);
        transcriber = { model, processor, tokenizer };
        loadedModelId = selectedModel.id;
      } catch (error) {
        await model.dispose();
        throw error;
      }
    }
    const { model, processor, tokenizer } = transcriber;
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
        ? Math.round(request.duration * SPEECH_SAMPLE_RATE)
        : request.audio.length;
    const total = speechWindowCount(frames);
    let chunks: AsyncIterable<SpeechAudioChunk> | Iterable<SpeechAudioChunk>;
    if (source && request.type === "transcribe-source") {
      const nativeSource = source;
      const nativeChannel = new SpeechChannel<SpeechAudioChunk>(
        controller.signal,
      );
      channel = nativeChannel;
      const accumulator = createWaveformAccumulator(frames, SPEECH_SAMPLE_RATE);
      waveform = accumulator;
      const resampler = new Mono16kResampler(nativeSource.metadata.sampleRate, {
        signal: controller.signal,
        onChunk(chunk) {
          accumulator.add(chunk.samples, chunk.startFrame);
          return nativeChannel.write(chunk);
        },
      });
      const mono = new Float32Array(4096);
      decode = (async () => {
        await nativeSource.decode(async (chunk) => {
          mono.fill(0, 0, chunk.numberOfFrames);
          for (const plane of chunk.planes)
            for (let index = 0; index < chunk.numberOfFrames; index++)
              mono[index] += plane[index] / chunk.numberOfChannels;
          await resampler.add(
            mono.subarray(0, chunk.numberOfFrames),
            chunk.startFrame,
          );
        });
        await resampler.finish(request.duration);
      })();
      // Observe producer failure immediately, including while inference is busy.
      void decode.then(
        () => nativeChannel.finish(),
        (error) => nativeChannel.fail(error),
      );
      chunks = nativeChannel;
    } else if (request.type === "transcribe-audio") {
      chunks = speechAudioChunks(request.audio);
    } else {
      throw new Error("Native audio preparation did not initialize.");
    }
    post({
      type: "status",
      jobId,
      message: `Transcribing audio on your device… window 1 of ${total}`,
    });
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
        onWindow: (completed) =>
          post({
            type: "status",
            jobId,
            message:
              completed < total
                ? `Transcribing audio on your device… window ${completed + 1} of ${total}`
                : "Finishing transcript…",
          }),
      },
    );
    await decode;
    if (waveform)
      post({ type: "waveform", jobId, waveform: waveform.finish() });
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
    source?.dispose();
    busy = false;
  }
};
