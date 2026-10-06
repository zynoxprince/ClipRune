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
