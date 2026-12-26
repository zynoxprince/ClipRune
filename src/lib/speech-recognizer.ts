import { openCohere } from "./cohere-transcribe";
import type { ModelFiles } from "./model-files";
import type { Recognizer } from "./recognize-speech";
import type { SpeechModel } from "./speech-models";
import { openGigaam, openIndicConformer } from "./spike-transcribe";

/** Makes a model ready to listen, except for Whisper. */
export function openRecognizer(
  { id }: SpeechModel,
  files: ModelFiles,
  language: string,
): Promise<Recognizer> {
  if (id === "cohere") return openCohere(files, language);
  if (id === "indic") return openIndicConformer(files);
  return openGigaam(files);
}
