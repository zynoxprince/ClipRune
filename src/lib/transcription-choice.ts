import {
  MAX_AUDIO_PREPARATION_BYTES,
  MAX_AUDIO_PREPARATION_SECONDS,
} from "./audio-preparation";
import { MAX_CLOUD_BYTES, MAX_CLOUD_SECONDS } from "./cloud-limits";
import {
  DEFAULT_SPEECH_MODEL,
  DEFAULT_TRANSCRIPTION_MODEL,
  isCloudSpeechModel,
  type TranscriptionModelId,
} from "./speech-models";

export type SpeechSource = { duration: number; bytes: number };

/** What keeps a model from transcribing this source, if anything does. */
export function speechModelProblem(
  model: TranscriptionModelId,
  { duration, bytes }: SpeechSource,
  hasKey: boolean,
): "size" | "key" | undefined {
  const cloud = isCloudSpeechModel(model);
  // Hosted models stream their audio, so they accept far longer sources.
  const fits = cloud
    ? duration <= MAX_CLOUD_SECONDS && bytes <= MAX_CLOUD_BYTES
    : duration <= MAX_AUDIO_PREPARATION_SECONDS &&
      bytes <= MAX_AUDIO_PREPARATION_BYTES;
  if (!fits) return "size";
  return cloud && !hasKey ? "key" : undefined;
}

/** The preferred model where it works, or else one that does. */
export function workingSpeechModel(
  preferred: TranscriptionModelId,
  source: SpeechSource,
  hasKey: boolean,
): TranscriptionModelId {
  return (
    [preferred, DEFAULT_SPEECH_MODEL, DEFAULT_TRANSCRIPTION_MODEL].find(
      (model) => !speechModelProblem(model, source, hasKey),
    ) ?? preferred
  );
}
