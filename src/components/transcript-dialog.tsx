"use client";
import { useEffect, useRef, useState } from "react";
import { FileText, Upload, Mic, LoaderCircle } from "lucide-react";
import { Dialog } from "./dialog";
import {
  parseSubtitles,
  plainTextCues,
  SubtitleLimitError,
} from "@/lib/transcript";
import { transcriptLimitError } from "@/lib/project-limits";
import {
  SPEECH_MODELS,
  getSpeechModel,
  type SpeechModelId,
} from "@/lib/speech-models";
import { TranscriptionFailure } from "./transcription-status";
import type { Cue } from "@/lib/types";
export function TranscriptDialog({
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
  transcriptionError,
  onDismissError,
  busy,
  status,
  onCancel,
}: {
  duration: number;
  hasMedia: boolean;
  mediaBytes?: number;
  onClose: () => void;
  onImport: (c: Cue[]) => void;
  onTranscribe: () => void;
  language: string;
  onLanguageChange: (language: string) => void;
  model: SpeechModelId;
  onModelChange: (model: SpeechModelId) => void;
  transcriptionError: string;
  onDismissError: () => void;
  busy: boolean;
  status: string;
  onCancel: () => void;
}) {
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
  const tooLarge = duration > 1200 || (mediaBytes ?? 0) > 100 * 1024 * 1024;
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
          On-device transcription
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
            onChange={async (e) => {
              const version = ++readVersion.current;
              const f = e.target.files?.[0];
              e.currentTarget.value = "";
              if (f) {
                if (f.size > 2000000) {
                  setError("Subtitle files must be under 2 MB.");
                  return;
                }
                setError("");
                const isCurrent = () =>
                  mounted.current && readVersion.current === version;
                try {
                  const value = await f.text();
                  if (isCurrent()) parse(value);
                } catch {
                  if (isCurrent())
                    setError(
                      "Could not read this subtitle file. Try choosing it again.",
                    );
                }
              }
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
            maxLength={300000}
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
          <h3>Private by design.</h3>
          <p className="muted">
            Whisper transcribes on your device. First use downloads the model
            and speech engine; your audio stays local. Review generated captions
            and timing.
          </p>
          <label className="field-label" htmlFor="speech-model">
            Speech model
          </label>
          <select
            id="speech-model"
            value={model}
            onChange={(event) =>
              onModelChange(getSpeechModel(event.target.value).id)
            }
            disabled={busy}
            aria-describedby="speech-model-help"
          >
            {SPEECH_MODELS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} —{" "}
                {option.id === "tiny" ? "faster" : "larger model"}
              </option>
            ))}
          </select>
          <p id="speech-model-help" className="hint">
            {model === "tiny"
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
            Up to 100 MiB and 20 minutes. Keep this tab open. For longer videos,
            import an SRT or VTT transcript.
          </p>
          {!busy && (
            <button
              className="button primary full"
              disabled={!hasMedia || tooLarge}
              onClick={() => {
                readVersion.current++;
                onTranscribe();
              }}
            >
              <Mic size={16} /> Download model & transcribe
            </button>
          )}
          {tooLarge && (
            <p className="error-text">
              This source exceeds the local transcription limit. Import a
              transcript to keep editing the full video.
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
