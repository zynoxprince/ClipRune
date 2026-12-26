"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FileText, Upload, Mic, LoaderCircle } from "lucide-react";
import { captionsTogether, type PartCaptions } from "@/lib/added-captions";
import { excerptOf, partOf, uncaptioned, videosOf } from "@/lib/excerpts";
import type { Range } from "@/lib/moves";
import { nameOf, partNamed } from "@/lib/parts";
import { nameStretches } from "@/lib/project-videos";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import {
  plainTextCues,
  readSubtitles,
  SubtitleLimitError,
} from "@/lib/transcript";
import { namesOf } from "@/lib/names";
import { PROJECT_LIMITS, transcriptLimitError } from "@/lib/project-limits";
import { wordsOf } from "@/lib/sentences";
import { speechSizeProblem } from "@/lib/speech-limits";
import {
  getCloudSpeechModel,
  localSpeechModel,
  getSpeechModel,
} from "@/lib/speech-models";
import { goOnAt } from "./go-on-at";
import { SpeechOptions, type SpeechChoice } from "./speech-options";
import styles from "./transcript-dialog.module.css";
import { TranscriptionFailure } from "./transcription-status";
import { NAME_LIST_CHARACTERS, useNameList } from "./use-name-list";
import type { TranscriptionProblem } from "./use-transcription";
import {
  sourceWord,
  type Cue,
  type Project,
  type SpeakerInfo,
} from "@/lib/types";

const MAX_PASTE = 300000;
const MAX_FILE_BYTES = 2000000;
const SCRIPT_ID = "script-to-follow";

export function TranscriptDialog({
  project,
  files,
  listens,
  hasMedia,
  mediaBytes,
  onClose,
  onImport,
  onTranscribe,
  model,
  onModelChange,
  language,
  onLanguageChange,
  latin,
  onLatinChange,
  hasKey,
  problem,
  onKeepBegun,
  onDismissProblem,
  busy,
  status,
  onCancel,
}: SpeechChoice & {
  project: Project;
  /** Captions to import right away, dropped on the window. */
  files?: readonly File[];
  /** Somebody comes to have the sound transcribed. */
  listens: boolean;
  hasMedia: boolean;
  mediaBytes?: number;
  onClose: () => void;
  /**
   * The people are the ones that a file names. Captions for some of the videos
   * leave those of the others alone.
   */
  onImport: (
    cues: Cue[],
    speakers?: SpeakerInfo[],
    only?: readonly Range[],
  ) => void;
  /** New captions are written like the script, unless that is empty. */
  onTranscribe: (script: string, only?: readonly Range[]) => void;
  hasKey: boolean;
  problem: TranscriptionProblem | null;
  onKeepBegun: () => void;
  onDismissProblem: () => void;
  busy: boolean;
  status: string;
  onCancel: () => void;
}) {
  const { duration, script: known = "", parts: videos = [] } = project;
  const word = sourceWord(project);
  /** What has no captions, next to all the rest that has some. */
  const waiting = uncaptioned(project);
  const late = nameStretches(project, waiting);
  const [listensTo, setListensTo] = useState<"waiting" | "all">("waiting");
  const only = waiting.length && listensTo === "waiting" ? waiting : undefined;
  /** The video that captions are for, if somebody has said so. */
  const [target, setTarget] = useState<number | "all">();
  const usual =
    waiting.length === 1 && !late.hasVoice
      ? partOf(project)(waiting[0])
      : "all";
  const cloudModel = getCloudSpeechModel(model);
  const cloud = cloudModel !== null;
  const [tab, setTab] = useState<"file" | "local">(
      busy || problem || listens ? "local" : "file",
    ),
    [text, setText] = useState(""),
    [script, setScript] = useState(known),
    [showsScript, setShowsScript] = useState(false),
    [error, setError] = useState("");
  /** Whether this text can be found in what is said. */
  const canListen =
    hasMedia &&
    !!text.trim() &&
    !text.includes("-->") &&
    text.length <= PROJECT_LIMITS.scriptCharacters;
  const scriptWords = wordsOf(script).length;
  const names = useNameList();
  const nameCount = namesOf(names.text).length;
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
  const tooLarge = speechSizeProblem(
    { duration, bytes: mediaBytes ?? 0 },
    only && excerptOf(project, only).duration,
  );
  /** Captions for one of the videos have the times of that one. */
  const lengthOf = (video: number | "all") =>
    video === "all"
      ? duration
      : excerptOf(project, videosOf(project, [video])).duration;
  const importCues = (
    cues: Cue[],
    speakers?: SpeakerInfo[],
    only?: readonly Range[],
  ) => {
    const limitError = transcriptLimitError(cues);
    if (limitError) {
      setError(limitError);
      return;
    }
    setError("");
    onImport(cues, speakers, only);
  };
  const importFor = (
    video: number | "all",
    cues: Cue[],
    speakers?: SpeakerInfo[],
  ) => {
    if (video === "all") return importCues(cues, speakers);
    const own = captionsTogether(project, [{ part: video, cues, speakers }]);
    importCues(own.cues, own.speakers, videosOf(project, [video]));
  };
  /** The captions in a text, unless there is something wrong with them. */
  const read = (value: string, video: number | "all") => {
    try {
      const found = readSubtitles(value, lengthOf(video));
      if (found.cues.length) return found;
      setError(
        "No valid timed captions found. Import an SRT or VTT file, or paste plain text below.",
      );
    } catch (error) {
      setError(
        error instanceof SubtitleLimitError
          ? error.message
          : "Could not parse this subtitle file. Check its SRT or VTT formatting and try again.",
      );
    }
  };
  const parse = (value: string, video: number | "all") => {
    const found = read(value, video);
    if (found) importFor(video, found.cues, found.speakers);
  };
  async function readFiles(chosen: readonly File[]) {
    const version = ++readVersion.current;
    const values = await Promise.all(
      chosen.map((file) =>
        file.size > MAX_FILE_BYTES ? undefined : file.text().catch(() => null),
      ),
    );
    if (!mounted.current || readVersion.current !== version) return;
    if (values.includes(undefined))
      return setError("Subtitle files must be under 2 MB.");
    if (values.includes(null))
      return setError(
        "Could not read this subtitle file. Try choosing it again.",
      );
    const [{ name }, ...others] = chosen;
    const [value] = values as string[];
    if (!others.length) {
      if (!/\.txt$/i.test(name) || value.includes("-->"))
        return parse(value, target ?? partNamed(videos, name) ?? usual);
      setError("");
      return setText(value.slice(0, MAX_PASTE));
    }
    // With several files, their names have to say which one is for which video.
    const found: PartCaptions[] = [];
    for (const [index, { name }] of chosen.entries()) {
      const part = partNamed(videos, name);
      if (part === undefined || found.some((other) => other.part === part))
        return setError(
          `Nobody can tell which ${word} “${name}” is for. Give it the name of the ${word}, or import it alone.`,
        );
      const own = read(values[index]!, part);
      if (!own) return;
      found.push({ ...own, part });
    }
    const { cues, speakers } = captionsTogether(project, found);
    const parts = found.map(({ part }) => part).sort((a, b) => a - b);
    importCues(cues, speakers, videosOf(project, parts));
  }
  const readDropped = useEffectEvent(readFiles);
  useEffect(() => {
    if (!files?.length) return;
    const timer = setTimeout(() => void readDropped(files));
    return () => clearTimeout(timer);
  }, [files]);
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
          {videos.length > 1 && (
            <>
              <label className="field-label" htmlFor="captions-for">
                For which {word}
              </label>
              <select
                id="captions-for"
                className={styles.whose}
                value={target ?? usual}
                onChange={({ target: { value } }) =>
                  setTarget(value === "all" ? value : Number(value))
                }
              >
                <option value="all">
                  All {videos.length} {word}s, one after the other
                </option>
                {videos.map(({ name }, part) => (
                  <option key={part} value={part}>
                    {part + 1} · {nameOf(name)}
                  </option>
                ))}
              </select>
            </>
          )}
          <button
            className="button secondary full"
            onClick={() => input.current?.click()}
          >
            <Upload size={16} /> Choose .srt or .vtt file
            {videos.length > 1 && "s"}
          </button>
          <input
            className="sr-only"
            aria-label="Import subtitle file"
            ref={input}
            type="file"
            accept=".srt,.vtt"
            multiple={videos.length > 1}
            onChange={(e) => {
              const chosen = [...(e.target.files ?? [])];
              e.currentTarget.value = "";
              if (chosen.length) void readFiles(chosen);
            }}
          />
          {videos.length > 1 && (
            <p className="hint">
              Files that are called like your {word}s find the right one by
              themselves, also several at once.
            </p>
          )}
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
            {canListen
              ? "Plain text is spread evenly over the whole length, unless ClipRune listens when every word is said. That works with any text that somebody reads."
              : "Plain text is spread evenly over the whole length. Review and adjust its timing before exporting."}
          </p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            {canListen && (
              <button
                className="button secondary"
                onClick={() => {
                  // What was read in the other videos is still true.
                  setScript(only && known ? `${known}\n\n${text}` : text);
                  setShowsScript(true);
                  setTab("local");
                  goOnAt(SCRIPT_ID);
                }}
              >
                Time it by the voice
              </button>
            )}
            <button
              className="button primary"
              disabled={!text.trim()}
              onClick={() => {
                readVersion.current++;
                const video = target ?? usual;
                if (text.includes("-->")) parse(text, video);
                else importFor(video, plainTextCues(text, lengthOf(video)));
              }}
            >
              Use transcript
            </button>
          </div>
        </>
      ) : (
        <>
          <h3>{cloud ? "Accurate cloud captions." : "Private by design."}</h3>
          <p className="muted">
            {cloudModel
              ? `${cloudModel.name} sends the audio to OpenRouter and ${cloudModel.vendor} using your OpenRouter key, and returns word-level timing. Choose a model on this device if the audio must stay here. Review generated captions and timing.`
              : `${getSpeechModel(localSpeechModel(model, language)).label} transcribes on your device. First use downloads the model and speech engine; your audio stays local. Review generated captions and timing.`}
          </p>
          {waiting.length > 0 && !busy && (
            <>
              <span className="field-label">What to transcribe</span>
              <Choice
                label="What to transcribe"
                value={listensTo}
                options={[
                  {
                    value: "waiting",
                    label: !late.hasVoice
                      ? `The ${late.isOne ? "one" : waiting.length} without captions`
                      : late.isOne
                        ? "Only your voice-over"
                        : "What has none yet",
                  },
                  {
                    value: "all",
                    label: videos.length
                      ? `All ${videos.length} ${word}s`
                      : `All of the ${word}`,
                  },
                ]}
                onChange={setListensTo}
              />
              <p className="hint">
                {only
                  ? `${late.subject} no captions yet. ${late.hasVoice ? "The other ones" : "Those of the others"} stay as they are.`
                  : "New captions take the place of the ones you have."}
              </p>
            </>
          )}
          <SpeechOptions
            model={model}
            onModelChange={onModelChange}
            language={language}
            onLanguageChange={onLanguageChange}
            latin={latin}
            onLatinChange={onLatinChange}
            disabled={busy}
          />
          <details className={styles.more}>
            <summary>
              Names and terms
              {nameCount > 0 && ` · ${nameCount.toLocaleString("en-US")}`}
            </summary>
            <textarea
              aria-label="Names and terms"
              dir="auto"
              rows={4}
              value={names.text}
              readOnly={busy}
              maxLength={NAME_LIST_CHARACTERS}
              placeholder={"ClipRune\nAnna Kowalski\nNext.js"}
              onChange={(event) => names.change(event.target.value)}
            />
            <p className="hint">
              One on each line, for all of your videos. Captions get them right,
              also where a speech model has never heard of them. They stay on
              this device.
            </p>
          </details>
          <details
            className={styles.more}
            open={showsScript}
            onToggle={(event) => setShowsScript(event.currentTarget.open)}
          >
            <summary id={SCRIPT_ID}>
              Follow a script
              {scriptWords > 0 &&
                ` · ${scriptWords.toLocaleString("en-US")} ${scriptWords === 1 ? "word" : "words"}`}
            </summary>
            <textarea
              aria-label="Script to follow"
              dir="auto"
              rows={4}
              value={script}
              readOnly={busy}
              maxLength={PROJECT_LIMITS.scriptCharacters}
              placeholder="Paste what was read…"
              onChange={(event) => setScript(event.target.value)}
            />
            <p className="hint">
              Where somebody says what is written here, captions get its names,
              spelling and punctuation. It stays on this device.
            </p>
          </details>
          <p className="hint">
            {cloud
              ? "Works for up to 4 hours, sent in two-minute pieces. Keep this tab open until it is done."
              : "Works for up to 4 hours. That takes a while, so keep this tab open. You can go on editing, and if you stop early you can keep the captions made so far."}
          </p>
          {!busy && (
            <div className="dialog-footer">
              {!hasMedia ? (
                <p className="hint">
                  Import a video to use local transcription. The sample already
                  has a transcript.
                </p>
              ) : tooLarge ? (
                <p className="error-text">
                  {tooLarge} You can still import a transcript.
                </p>
              ) : (
                cloudModel &&
                !hasKey && (
                  <p className="error-text">
                    Add your OpenRouter API key in AI settings to use{" "}
                    {cloudModel.name}, or choose a model on this device.
                  </p>
                )
              )}
              <button
                className="button primary full"
                disabled={!hasMedia || !!tooLarge || (cloud && !hasKey)}
                onClick={() => {
                  readVersion.current++;
                  onTranscribe(script, only);
                }}
              >
                <Mic size={16} />{" "}
                {cloudModel
                  ? `Transcribe with ${cloudModel.name}`
                  : "Download model & transcribe"}
              </button>
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}
