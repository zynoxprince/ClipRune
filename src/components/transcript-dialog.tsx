"use client";
import { useRef, useState } from "react";
import { FileText, Upload, Mic, LoaderCircle } from "lucide-react";
import { Dialog } from "./dialog";
import { parseSubtitles, plainTextCues } from "@/lib/transcript";
import { transcriptLimitError } from "@/lib/project-limits";
import type { Cue } from "@/lib/types";
export function TranscriptDialog({
  duration,
  hasMedia,
  onClose,
  onImport,
  onTranscribe,
  busy,
  status,
  onCancel,
}: {
  duration: number;
  hasMedia: boolean;
  onClose: () => void;
  onImport: (c: Cue[]) => void;
  onTranscribe: (language: string) => void;
  busy: boolean;
  status: string;
  onCancel: () => void;
}) {
  const [tab, setTab] = useState<"file" | "local">("file"),
    [text, setText] = useState(""),
    [language, setLanguage] = useState("english"),
    [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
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
    const cues = parseSubtitles(value, duration);
    if (!cues.length) {
      setError(
        "No valid timed captions found. Import an SRT or VTT file, or paste plain text below.",
      );
      return;
    }
    importCues(cues);
  };
  return (
    <Dialog title="Give your video a voice" onClose={onClose}>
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
              const f = e.target.files?.[0];
              if (f) {
                if (f.size > 2000000) {
                  setError("Subtitle files must be under 2 MB.");
                  return;
                }
                parse(await f.text());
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
            Whisper Tiny runs directly in your browser. The first run downloads
            a speech model (approximately 100 MB); your audio is never uploaded.
            Accuracy varies by language and recording quality. Short caption
            timing is estimated within speech segments.
          </p>
          <label className="field-label" htmlFor="language">
            Spoken language
          </label>
          <select
            id="language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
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
            Best for shorter videos. Long recordings can use significant memory.
            Keep this tab open.
          </p>
          {busy ? (
            <div className="transcribing" role="status">
              <LoaderCircle className="spin" size={18} />
              <span>{status}</span>
              <button className="text-link" onClick={onCancel}>
                Cancel
              </button>
            </div>
          ) : (
            <button
              className="button primary full"
              disabled={!hasMedia}
              onClick={() => onTranscribe(language)}
            >
              <Mic size={16} /> Download model & transcribe
            </button>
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
