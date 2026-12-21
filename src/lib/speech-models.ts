/** Audited multilingual Whisper q8 snapshots; user input never becomes a URL. */
export type SpeechModelId = "tiny" | "base";
export type SpeechModel = Readonly<{
  id: SpeechModelId;
  label: string;
  repository: string;
  revision: string;
  /** Unique required q8 asset bytes, excluding README and unused token maps. */
  modelDownloadBytes: number;
}>;

export const DEFAULT_SPEECH_MODEL: SpeechModelId = "tiny";
export const SPEECH_MODELS: readonly SpeechModel[] = Object.freeze([
  Object.freeze({
    id: "tiny",
    label: "Whisper Tiny",
    repository: "onnx-community/whisper-tiny",
    revision: "ff4177021cc41f7db950912b73ea4fdf7d01d8e7",
    modelDownloadBytes: 43_613_734,
  }),
  Object.freeze({
    id: "base",
    label: "Whisper Base",
    repository: "onnx-community/whisper-base",
    revision: "1846881b6b3a3024392c1eea3ad983695bc23925",
    modelDownloadBytes: 79_664_191,
  }),
]);

export function getSpeechModel(
  value: unknown = DEFAULT_SPEECH_MODEL,
): SpeechModel {
  const model = SPEECH_MODELS.find((candidate) => candidate.id === value);
  if (!model)
    throw new Error(
      "Choose a supported speech model: Whisper Tiny or Whisper Base.",
    );
  return model;
}

/** Hosted options: audio is sent to OpenRouter, which routes it to the vendor. */
export type CloudSpeechModelId = "scribe-v2" | "gemini-3.5-transcribe";
export type CloudSpeechModel = Readonly<{
  id: CloudSpeechModelId;
  /** Short name used in status messages and buttons. */
  name: string;
  label: string;
  /** Company that receives the audio from OpenRouter. */
  vendor: string;
  openRouterId: string;
  /** Why someone would pick this model, shown in the model menu. */
  strength: string;
}>;

export const CLOUD_SPEECH_MODELS: readonly CloudSpeechModel[] = Object.freeze([
  Object.freeze({
    id: "scribe-v2",
    name: "Scribe v2",
    label: "ElevenLabs Scribe v2",
    vendor: "ElevenLabs",
    openRouterId: "elevenlabs/scribe-v2",
    strength: "most accurate word timing",
  }),
  Object.freeze({
    id: "gemini-3.5-transcribe",
    name: "Gemini 3.5 Transcribe",
    label: "Google Gemini 3.5 Transcribe",
    vendor: "Google",
    openRouterId: "google/gemini-3.5-transcribe",
    strength: "great for multiple languages",
  }),
]);
/** The default hosted model. */
export const CLOUD_SPEECH_MODEL = CLOUD_SPEECH_MODELS[0] as CloudSpeechModel;

export type TranscriptionModelId = CloudSpeechModelId | SpeechModelId;
export const DEFAULT_TRANSCRIPTION_MODEL: TranscriptionModelId =
  CLOUD_SPEECH_MODEL.id;

export function getCloudSpeechModel(value: unknown): CloudSpeechModel | null {
  return CLOUD_SPEECH_MODELS.find((model) => model.id === value) ?? null;
}

export function isCloudSpeechModel(
  value: unknown,
): value is CloudSpeechModelId {
  return getCloudSpeechModel(value) !== null;
}

/** The preferred model, or one that needs no key while there is none. */
export function workingSpeechModel(
  preferred: TranscriptionModelId,
  hasKey: boolean,
): TranscriptionModelId {
  return isCloudSpeechModel(preferred) && !hasKey
    ? DEFAULT_SPEECH_MODEL
    : preferred;
}

export function getTranscriptionModel(value: unknown): TranscriptionModelId {
  return getCloudSpeechModel(value)?.id ?? getSpeechModel(value).id;
}

const LANGUAGE_CODES: Readonly<Record<string, string>> = Object.freeze({
  english: "en",
  spanish: "es",
  french: "fr",
  german: "de",
  hindi: "hi",
  portuguese: "pt",
  italian: "it",
  japanese: "ja",
  chinese: "zh",
  arabic: "ar",
  russian: "ru",
  korean: "ko",
  dutch: "nl",
});

/** Languages offered for transcription, as Whisper names them. */
export const SPOKEN_LANGUAGES: readonly string[] = Object.keys(LANGUAGE_CODES);

/** ISO 639-1 code for a spoken-language name; unknown names auto-detect. */
export function speechLanguageCode(language: string): string | undefined {
  return LANGUAGE_CODES[language.trim().toLowerCase()];
}
