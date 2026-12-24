"use client";
import {
  CLOUD_SPEECH_MODELS,
  getTranscriptionModel,
  isCloudSpeechModel,
  SPEECH_MODELS,
  SPOKEN_LANGUAGES,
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

/** Which model listens to the video, and in what language. */
export function SpeechOptions({
  model,
  onModelChange,
  language,
  onLanguageChange,
  latin,
  onLatinChange,
  disabled,
}: SpeechChoice & { disabled?: boolean }) {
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
        {SPEECH_MODELS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label} — {option.id === "tiny" ? "faster" : "larger model"}
          </option>
        ))}
      </select>
      <p id="speech-model-help" className="hint">
        {isCloudSpeechModel(model)
          ? "Billed to your OpenRouter account by audio length. Needs an internet connection."
          : model === "tiny"
            ? "About 44 MB of model files, plus the speech engine. Faster processing and lower memory use."
            : "About 80 MB of model files, plus the speech engine. May improve recognition; takes longer and uses more memory. Choose Tiny on slower devices."}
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
