"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FileText, Upload, Mic, LoaderCircle } from "lucide-react";
import { Dialog } from "./dialog";
import {
  plainTextCues,
  readSubtitles,
  SubtitleLimitError,
} from "@/lib/transcript";
import { transcriptLimitError } from "@/lib/project-limits";
import { speechSizeProblem } from "@/lib/speech-limits";
import { getCloudSpeechModel } from "@/lib/speech-models";
import { SpeechOptions, type SpeechChoice } from "./speech-options";
import { TranscriptionFailure } from "./transcription-status";
import type { TranscriptionProblem } from "./use-transcription";
import type { Cue, SpeakerInfo } from "@/lib/types";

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
  problem,
  onKeepBegun,
  onDismissProblem,
  busy,
  status,
  onCancel,
}: SpeechChoice & {
  /** Captions to import right away, dropped on the window. */
  file?: File;
  duration: number;
  hasMedia: boolean;
  mediaBytes?: number;
  onClose: () => void;
  /** The people are the ones that a file names. */
  onImport: (cues: Cue[], speakers?: SpeakerInfo[]) => void;
  onTranscribe: () => void;
  hasKey: boolean;
  problem: TranscriptionProblem | null;
  onKeepBegun: () => void;
  onDismissProblem: () => void;
  busy: boolean;
  status: string;
  onCancel: () => void;
}) {
  const cloudModel = getCloudSpeechModel(model);
  const cloud = cloudModel !== null;
  const [tab, setTab] = useState<"file" | "local">(
      busy || problem ? "local" : "file",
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
  const tooLarge = speechSizeProblem({ duration, bytes: mediaBytes ?? 0 });
  const importCues = (cues: Cue[], speakers?: SpeakerInfo[]) => {
    const limitError = transcriptLimitError(cues);
    if (limitError) {
      setError(limitError);
      return;
    }
    setError("");
    onImport(cues, speakers);
  };
  const parse = (value: string) => {
    let found: ReturnType<typeof readSubtitles>;
    try {
      found = readSubtitles(value, duration);
    } catch (error) {
      setError(
        error instanceof SubtitleLimitError
          ? error.message
          : "Could not parse this subtitle file. Check its SRT or VTT formatting and try again.",
      );
      return;
    }
    if (!found.cues.length) {
      setError(
        "No valid timed captions found. Import an SRT or VTT file, or paste plain text below.",
      );
      return;
    }
    importCues(found.cues, found.speakers);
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
      {problem && !busy && (
        <TranscriptionFailure
          problem={problem}
          onKeep={onKeepBegun}
          onDismiss={onDismissProblem}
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
            placeholder="Paste SRT / VTT captions, or the words that are spoken…"
            maxLength={MAX_PASTE}
          />
          <p className="hint">
            Plain text is spread evenly over the whole length. Review and adjust
            its timing before exporting.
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
              ? `${cloudModel.name} sends the audio to OpenRouter and ${cloudModel.vendor} using your OpenRouter key, and returns word-level timing. Choose on-device Whisper if the audio must stay on this device. Review generated captions and timing.`
              : "Whisper transcribes on your device. First use downloads the model and speech engine; your audio stays local. Review generated captions and timing."}
          </p>
          <SpeechOptions
            model={model}
            onModelChange={onModelChange}
            language={language}
            onLanguageChange={onLanguageChange}
            disabled={busy}
          />
          <p className="hint">
            {cloud
              ? "Works for up to 4 hours, sent in two-minute pieces. Keep this tab open until it is done."
              : "Works for up to 4 hours. That takes a while, so keep this tab open. You can go on editing, and if you stop early you can keep the captions made so far."}
          </p>
          {!busy && (
            <button
              className="button primary full"
              disabled={!hasMedia || !!tooLarge || (cloud && !hasKey)}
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
              {tooLarge} You can still import a transcript.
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
