"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FileText, Upload, Mic, LoaderCircle } from "lucide-react";
import { Dialog } from "./dialog";
import {
  parseSubtitles,
  plainTextCues,
  SubtitleLimitError,
} from "@/lib/transcript";
import { transcriptLimitError } from "@/lib/project-limits";
import { MAX_CLOUD_BYTES, MAX_CLOUD_SECONDS } from "@/lib/cloud-limits";
import {
  CLOUD_SPEECH_MODELS,
  SPEECH_MODELS,
  getCloudSpeechModel,
  getTranscriptionModel,
  type TranscriptionModelId,
} from "@/lib/speech-models";
import { TranscriptionFailure } from "./transcription-status";
import type { Cue } from "@/lib/types";

const MAX_PASTE = 300000;
const MAX_FILE_BYTES = 2000000;

export function TranscriptDialog({
  file,
  duration,
  hasMedia,
  mediaBytes,
  onClose,
  onImport,
  onTranscribe,
  language,
  onLanguageChange,
  model,
  onModelChange,
  hasKey,
  transcriptionError,
  onDismissError,
  busy,
  status,
  onCancel,
}: {
  /** Captions to import right away, dropped on the window. */
  file?: File;
  duration: number;
  hasMedia: boolean;
  mediaBytes?: number;
  onClose: () => void;
  onImport: (c: Cue[]) => void;
  onTranscribe: () => void;
  language: string;
  onLanguageChange: (language: string) => void;
  model: TranscriptionModelId;
  onModelChange: (model: TranscriptionModelId) => void;
  hasKey: boolean;
  transcriptionError: string;
  onDismissError: () => void;
  busy: boolean;
  status: string;
  onCancel: () => void;
}) {
  const cloudModel = getCloudSpeechModel(model);
  const cloud = cloudModel !== null;
  const [tab, setTab] = useState<"file" | "local">(
      busy || transcriptionError ? "local" : "file",
    ),
    [text, setText] = useState(""),
    [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const readVersion = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      readVersion.current += 1;
    };
  }, []);
  const close = () => {
    readVersion.current++;
    onClose();
  };
  // Hosted models stream their audio, so they accept far longer sources.
  const tooLarge = cloud
    ? duration > MAX_CLOUD_SECONDS || (mediaBytes ?? 0) > MAX_CLOUD_BYTES
    : duration > 1200 || (mediaBytes ?? 0) > 100 * 1024 * 1024;
  const importCues = (cues: Cue[]) => {
    const limitError = transcriptLimitError(cues);
    if (limitError) {
      setError(limitError);
      return;
    }
    setError("");
    onImport(cues);
  };
  const parse = (value: string) => {
    let cues: Cue[];
    try {
      cues = parseSubtitles(value, duration);
    } catch (error) {
      setError(
        error instanceof SubtitleLimitError
          ? error.message
          : "Could not parse this subtitle file. Check its SRT or VTT formatting and try again.",
      );
      return;
    }
    if (!cues.length) {
      setError(
        "No valid timed captions found. Import an SRT or VTT file, or paste plain text below.",
      );
      return;
    }
    importCues(cues);
  };
  async function readFile(chosen: File) {
    const version = ++readVersion.current;
    const value =
      chosen.size > MAX_FILE_BYTES
        ? undefined
        : await chosen.text().catch(() => null);
    if (!mounted.current || readVersion.current !== version) return;
    if (value === undefined) setError("Subtitle files must be under 2 MB.");
    else if (value === null)
      setError("Could not read this subtitle file. Try choosing it again.");
    else if (/\.txt$/i.test(chosen.name) && !value.includes("-->")) {
      setError("");
      setText(value.slice(0, MAX_PASTE));
    } else parse(value);
  }
  const readDropped = useEffectEvent(readFile);
  useEffect(() => {
    if (!file) return;
    const timer = setTimeout(() => void readDropped(file));
    return () => clearTimeout(timer);
  }, [file]);
  return (
    <Dialog title="Give your video a voice" onClose={close}>
      <div className="segmented wide">
        <button
          className={tab === "file" ? "active" : ""}
          onClick={() => setTab("file")}
        >
          <FileText size={15} />
          Import transcript
        </button>
        <button
          className={tab === "local" ? "active" : ""}
          onClick={() => setTab("local")}
        >
          <Mic size={15} />
          Transcribe audio
        </button>
      </div>
      {transcriptionError && !busy && (
        <TranscriptionFailure
          message={transcriptionError}
          onDismiss={onDismissError}
        />
      )}
      {busy && (
        <div className="transcribing" role="status">
          <LoaderCircle className="spin" size={18} />
          <span>{status}</span>
          <button className="text-link" onClick={onCancel}>
            Cancel
          </button>
        </div>
      )}
      {tab === "file" ? (
        <>
          <p className="muted">
            Import timed captions for accurate clip discovery, or paste a
            transcript to get started.
          </p>
          <button
            className="button secondary full"
            onClick={() => input.current?.click()}
          >
            <Upload size={16} /> Choose .srt or .vtt file
          </button>
          <input
            className="sr-only"
            aria-label="Import subtitle file"
            ref={input}
            type="file"
            accept=".srt,.vtt"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.currentTarget.value = "";
              if (chosen) void readFile(chosen);
            }}
          />
          <label className="field-label" htmlFor="transcript-input">
            Or paste a transcript
          </label>
          <textarea
            id="transcript-input"
            rows={7}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste SRT / VTT captions, or the words spoken in your video…"
            maxLength={MAX_PASTE}
          />
          <p className="hint">
            Plain text is spread proportionally across the video. Review and
            adjust its timing before exporting.
          </p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="button primary"
              disabled={!text.trim()}
              onClick={() => {
                readVersion.current++;
                if (text.includes("-->")) parse(text);
                else importCues(plainTextCues(text, duration));
              }}
            >
              Use transcript
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="feature-icon">
            <Mic size={24} />
          </div>
          <h3>{cloud ? "Accurate cloud captions." : "Private by design."}</h3>
          <p className="muted">
            {cloudModel
              ? `${cloudModel.name} sends this video's audio to OpenRouter and ${cloudModel.vendor} using your OpenRouter key, and returns word-level timing. Choose on-device Whisper if the audio must stay on this device. Review generated captions and timing.`
              : "Whisper transcribes on your device. First use downloads the model and speech engine; your audio stays local. Review generated captions and timing."}
          </p>
          <label className="field-label" htmlFor="speech-model">
            Speech model
          </label>
          <select
            id="speech-model"
            value={model}
            onChange={(event) =>
              onModelChange(getTranscriptionModel(event.target.value))
            }
            disabled={busy}
            aria-describedby="speech-model-help"
          >
            {CLOUD_SPEECH_MODELS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} — {option.strength}, uses your key
              </option>
            ))}
            {SPEECH_MODELS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} —{" "}
                {option.id === "tiny" ? "faster" : "larger model"}
              </option>
            ))}
          </select>
          <p id="speech-model-help" className="hint">
            {cloud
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
            onChange={(e) => onLanguageChange(e.target.value)}
            disabled={busy}
          >
            {[
              "english",
              "spanish",
              "french",
              "german",
              "hindi",
              "portuguese",
              "italian",
              "japanese",
              "chinese",
              "arabic",
              "russian",
              "korean",
              "dutch",
            ].map((l) => (
              <option key={l} value={l}>
                {l[0].toUpperCase() + l.slice(1)}
              </option>
            ))}
          </select>
          <p className="hint">
            {cloud
              ? "Up to 4 hours and 8 GB, streamed in two-minute pieces. Keep this tab open. Longer videos can use an imported SRT or VTT transcript."
              : "Up to 100 MiB and 20 minutes. Keep this tab open. For longer videos, import an SRT or VTT transcript, or use a cloud model."}
          </p>
          {!busy && (
            <button
              className="button primary full"
              disabled={!hasMedia || tooLarge || (cloud && !hasKey)}
              onClick={() => {
                readVersion.current++;
                onTranscribe();
              }}
            >
              <Mic size={16} />{" "}
              {cloudModel
                ? `Transcribe with ${cloudModel.name}`
                : "Download model & transcribe"}
            </button>
          )}
          {cloudModel && !hasKey && (
            <p className="error-text">
              Add your OpenRouter API key in AI settings to use{" "}
              {cloudModel.name}, or choose on-device Whisper.
            </p>
          )}
          {tooLarge && (
            <p className="error-text">
              {cloud
                ? "This source exceeds the 4 hour or 8 GB limit. Import a transcript to keep editing the full video."
                : "This source exceeds the on-device limit of 100 MiB and 20 minutes. Choose a cloud model, or import a transcript."}
            </p>
          )}
          {!hasMedia && (
            <p className="hint">
              Import a video to use local transcription. The sample already has
              a transcript.
            </p>
          )}
        </>
      )}
    </Dialog>
  );
}
