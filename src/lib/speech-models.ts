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

/** Hosted option: audio is sent to OpenRouter, which routes it to ElevenLabs. */
export const CLOUD_SPEECH_MODEL = Object.freeze({
  id: "scribe-v2",
  label: "ElevenLabs Scribe v2",
  openRouterId: "elevenlabs/scribe-v2",
} as const);
export type TranscriptionModelId = typeof CLOUD_SPEECH_MODEL.id | SpeechModelId;
export const DEFAULT_TRANSCRIPTION_MODEL: TranscriptionModelId =
  CLOUD_SPEECH_MODEL.id;

export function getTranscriptionModel(value: unknown): TranscriptionModelId {
  return value === CLOUD_SPEECH_MODEL.id ? value : getSpeechModel(value).id;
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

/** ISO 639-1 code for a spoken-language name; unknown names auto-detect. */
export function speechLanguageCode(language: string): string | undefined {
  return LANGUAGE_CODES[language.trim().toLowerCase()];
}
