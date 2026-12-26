"use client";
import {
  CLOUD_SPEECH_MODELS,
  getSpeechModel,
  getTranscriptionModel,
  isCloudSpeechModel,
  speechModelFor,
  speechModelsFor,
  SPOKEN_LANGUAGES,
  type SpeechModel,
  type TranscriptionModelId,
} from "@/lib/speech-models";

export type SpeechChoice = {
  model: TranscriptionModelId;
  onModelChange: (model: TranscriptionModelId) => void;
  language: string;
  onLanguageChange: (language: string) => void;
  /** Whether captions in Hindi get Latin letters. */
  latin: boolean;
  onLatinChange: (latin: boolean) => void;
};

/** What it takes to use a model on this device, and what comes of it. */
const describe = ({ modelDownloadBytes, timesWords, languages }: SpeechModel) =>
  [
    `Downloads about ${Math.round(modelDownloadBytes / 1e6)} MB of model files once, plus the speech engine.`,
    timesWords
      ? "Knows when every word is said, so single words and “um” can be cut."
      : "Does not know when every single word is said.",
    timesWords && languages.length > 1
      ? "Needs about 1 GB of memory; choose Whisper on phones and older computers."
      : "",
  ]
    .filter(Boolean)
    .join(" ");

/** Which model listens to the video, and in what language. */
export function SpeechOptions({
  model: preferred,
  onModelChange,
  language,
  onLanguageChange,
  latin,
  onLatinChange,
  disabled,
}: SpeechChoice & { disabled?: boolean }) {
  const model = speechModelFor(preferred, language);
  return (
    <>
      <label className="field-label" htmlFor="speech-model">
        Speech model
      </label>
      <select
        id="speech-model"
        value={model}
        onChange={(event) =>
          onModelChange(getTranscriptionModel(event.target.value))
        }
        disabled={disabled}
        aria-describedby="speech-model-help"
      >
        {CLOUD_SPEECH_MODELS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label} — {option.strength}, uses your key
          </option>
        ))}
        {speechModelsFor(language).map((option) => (
          <option key={option.id} value={option.id}>
            {option.label} — {option.strength}
          </option>
        ))}
      </select>
      <p id="speech-model-help" className="hint">
        {isCloudSpeechModel(model)
          ? "Billed to your OpenRouter account by audio length. Needs an internet connection."
          : describe(getSpeechModel(model))}
      </p>
      <label className="field-label" htmlFor="language">
        Spoken language
      </label>
      <select
        id="language"
        value={language}
        onChange={(event) => onLanguageChange(event.target.value)}
        disabled={disabled}
      >
        {SPOKEN_LANGUAGES.map((name) => (
          <option key={name} value={name}>
            {name[0].toUpperCase() + name.slice(1)}
          </option>
        ))}
      </select>
      {language === "hindi" && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={latin}
            onChange={(event) => onLatinChange(event.target.checked)}
            disabled={disabled}
          />
          <span>
            Write it in Latin letters (Hinglish)
            <small>
              “नमस्ते दोस्तों” becomes “namaste doston”, as in chats. That
              happens on this device.
            </small>
          </span>
        </label>
      )}
    </>
  );
}
