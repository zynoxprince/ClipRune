import { isSmallDevice } from "./device";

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
const allBut = (...others: string[]) =>
  SPOKEN_LANGUAGES.filter((language) => !others.includes(language));

/** Audited snapshots of open models; user input never becomes a URL. */
export type SpeechModelId = "cohere" | "indic" | "gigaam" | "base" | "tiny";
export type SpeechModel = Readonly<{
  id: SpeechModelId;
  label: string;
  /** Why someone would pick this model, shown in the model menu. */
  strength: string;
  repository: string;
  revision: string;
  /** What it cannot understand anybody without, and how many bytes that is. */
  files: Readonly<Record<string, number>>;
  /** All that comes, which can be a little more. */
  modelDownloadBytes: number;
  /** Where it understands enough to be of use. */
  languages: readonly string[];
  /** Whether it knows when every single word is said. */
  timesWords: boolean;
}>;

/** What listens on this device. The best one for a language comes first. */
export const SPEECH_MODELS: readonly SpeechModel[] = Object.freeze([
  Object.freeze({
    id: "cohere",
    label: "Cohere Transcribe",
    strength: "most accurate on this device",
    repository: "ryusei-46/cohere-transcribe-2-nano-ONNX",
    revision: "6166e6d4a54f07f5d8a3524961d9edbc5cfc8502",
    files: Object.freeze({
      "onnx/encoder_int8h.onnx": 340_897_245,
      "onnx/decoder_int8.onnx": 92_517_497,
      "tokenizer.json": 1_816_684,
      "alignment_tokenizer/tokenizer.json": 1_639_617,
    }),
    modelDownloadBytes: 436_871_043,
    languages: allBut("hindi", "russian"),
    timesWords: true,
  }),
  Object.freeze({
    id: "indic",
    label: "IndicConformer",
    strength: "made for Hindi, on this device",
    repository: "Soothsayer-CK/indicconformer",
    revision: "21928ec56c18c413f21d528f6c9fd34c2b9d00e7",
    files: Object.freeze({
      "onnx/indic-hi/model.int8.onnx": 187_794_735,
      "onnx/indic-hi/tokens.txt": 2_700,
    }),
    modelDownloadBytes: 187_797_435,
    languages: ["hindi"],
    timesWords: true,
  }),
  Object.freeze({
    id: "gigaam",
    label: "GigaAM",
    strength: "made for Russian, on this device",
    repository: "istupakov/gigaam-v4-onnx",
    revision: "8dc5855a691fb7f77081a46bf74c33980647c137",
    files: Object.freeze({
      "v4_ctc.int8.onnx": 250_327_515,
      "v4_ctc_e2e_vocab.txt": 843,
    }),
    modelDownloadBytes: 250_328_358,
    languages: ["russian"],
    // It only knows that roughly, which is enough for captions but not to cut.
    timesWords: false,
  }),
  // Whisper writes Hindi in the letters of Urdu, and hardly any of it is right.
  Object.freeze({
    id: "base",
    label: "Whisper Base",
    strength: "lighter, but less accurate",
    repository: "onnx-community/whisper-base",
    revision: "1846881b6b3a3024392c1eea3ad983695bc23925",
    files: Object.freeze({
      "onnx/encoder_model_quantized.onnx": 23_201_314,
      "onnx/decoder_model_merged_quantized.onnx": 53_693_315,
      "tokenizer.json": 2_480_466,
      "preprocessor_config.json": 339,
    }),
    modelDownloadBytes: 79_664_191,
    languages: allBut("hindi"),
    timesWords: false,
  }),
  Object.freeze({
    id: "tiny",
    label: "Whisper Tiny",
    strength: "smallest download, least accurate",
    repository: "onnx-community/whisper-tiny",
    revision: "ff4177021cc41f7db950912b73ea4fdf7d01d8e7",
    files: Object.freeze({
      "onnx/encoder_model_quantized.onnx": 10_124_990,
      "onnx/decoder_model_merged_quantized.onnx": 30_719_241,
      "tokenizer.json": 2_480_466,
      "preprocessor_config.json": 339,
    }),
    modelDownloadBytes: 43_613_734,
    languages: allBut("hindi"),
    timesWords: false,
  }),
]);

export function getSpeechModel(value: unknown): SpeechModel {
  const model = SPEECH_MODELS.find((candidate) => candidate.id === value);
  if (!model) throw new Error("Choose a supported speech model.");
  return model;
}
/** The models on this device that are worth using for a language. */
export const speechModelsFor = (language: string): readonly SpeechModel[] =>
  SPEECH_MODELS.filter(({ languages }) => languages.includes(language));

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

/** What listens on this device to somebody who prefers a model. */
export function localSpeechModel(
  preferred: TranscriptionModelId,
  language: string,
): SpeechModelId {
  const models = speechModelsFor(language);
  const own = models.find(({ id }) => id === preferred);
  // The best one needs more memory than a phone likes to give away.
  const isUnasked = isCloudSpeechModel(preferred);
  const usual = isUnasked && isSmallDevice() ? models.at(-1) : models[0];
  return (own ?? usual ?? SPEECH_MODELS[0]).id;
}
/** The same choice for a language, as not every model knows all of them. */
export const speechModelFor = (
  choice: TranscriptionModelId,
  language: string,
): TranscriptionModelId =>
  isCloudSpeechModel(choice) ? choice : localSpeechModel(choice, language);
/** The preferred model, or one that needs no key while there is none. */
export const workingSpeechModel = (
  preferred: TranscriptionModelId,
  hasKey: boolean,
  language: string,
): TranscriptionModelId =>
  isCloudSpeechModel(preferred) && hasKey
    ? preferred
    : localSpeechModel(preferred, language);
/** Whether captions from a model come with the time of every word. */
export const timesWords = (model: TranscriptionModelId): boolean =>
  isCloudSpeechModel(model) || getSpeechModel(model).timesWords;

export function getTranscriptionModel(value: unknown): TranscriptionModelId {
  return getCloudSpeechModel(value)?.id ?? getSpeechModel(value).id;
}
