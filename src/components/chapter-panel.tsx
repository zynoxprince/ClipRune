"use client";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  ArrowLeftToLine,
  Captions,
  LoaderCircle,
  Plus,
  Scissors,
  Sparkles,
  TableOfContents,
  Trash2,
} from "lucide-react";
import {
  chapterAt,
  chapterRows,
  chaptersOf,
  chaptersOfSource,
  chaptersProblem,
  nameOfChapter,
} from "@/lib/chapters";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { formatTime } from "@/lib/transcript";
import { sourceWord, type Chapter, type Project } from "@/lib/types";
import { CopyButton } from "./copy-button";
import { counted } from "./join-list";
import type { ChapterTools } from "./use-chapters";
import listStyles from "./clip-list.module.css";
import styles from "./chapter-panel.module.css";

/** What a video is about from when on, like a table of contents. */
export function ChapterPanel({
  project,
  time,
  playing,
  tools,
  seek,
  onCaptions,
  onSettings,
  onClips,
  onPost,
}: {
  project: Project;
  time: number;
  playing: boolean;
  tools: ChapterTools;
  seek: (time: number) => void;
  /** Gets the words that chapters are found in. */
  onCaptions: () => void;
  onSettings: () => void;
  /** Makes a clip of each of them. */
  onClips: () => void;
  /** Goes to where a clip has those that are left in it. */
  onPost: () => void;
}) {
  const { cues, duration } = project;
  const chapters = chaptersOf(project);
  const current = chapterAt(chapters, time);
  const list = useRef<HTMLDivElement>(null);
  // Read along while playing, but never pull the list from under a cursor.
  useEffect(() => {
    if (!playing || list.current?.contains(document.activeElement)) return;
    void list.current
      ?.querySelector("[data-current]")
      ?.scrollIntoView({ block: "nearest" });
  }, [playing, current]);
  const marks = useMemo(() => chaptersOfSource(project), [project]);
  const source = sourceWord(project);
  const askAi = () => (tools.canUseAi ? tools.find("ai") : onSettings());
  return (
    <>
      {!!chapters.length && (
        <div className={styles.toolbar}>
          {tools.busy ? (
            <Working tools={tools} />
          ) : (
            <>
              <span>{counted(chapters.length, "chapter")}</span>
              <button
                className="text-link"
                title="Begin another chapter with the words at the playhead"
                onClick={tools.write}
              >
                <Plus size={13} aria-hidden="true" /> Add at playhead
              </button>
            </>
          )}
        </div>
      )}
      <div className={styles.list} ref={list}>
        {chapters.length ? (
          <>
            <ol aria-label="Chapters">
              {chapters.map((chapter, index) => (
                <Row
                  key={chapter.id}
                  chapter={chapter}
                  index={index}
                  isCurrent={index === current}
                  isTyping={tools.typing === chapter.id}
                  tools={tools}
                  seek={seek}
                />
              ))}
            </ol>
            <button className={listStyles.offer} onClick={onClips}>
              <Scissors size={18} aria-hidden="true" />
              <span>
                <strong>Make a clip of each</strong>
                To publish them one by one
              </span>
            </button>
            <p className={styles.again}>
              <button
                className="text-link"
                disabled={!!tools.busy || !cues.length}
                onClick={() => tools.find("device")}
              >
                Find again
              </button>
              <button
                className="text-link"
                disabled={!!tools.busy || !cues.length}
                title="Your AI model gets the captions through OpenRouter"
                onClick={askAi}
              >
                Find with AI
              </button>
              <button className="text-link" onClick={tools.removeAll}>
                Remove all
              </button>
            </p>
          </>
        ) : (
          <Empty
            hasCaptions={!!cues.length}
            tools={tools}
            onCaptions={onCaptions}
            onAi={askAi}
          />
        )}
      </div>
      {!!chapters.length && (
        <div className={styles.footer}>
          <CopyButton
            text={chapterRows(marks)}
            label="Copy chapters"
            className="button secondary full"
          />
          <p>
            {chaptersProblem(marks, duration, project) ?? (
              <>
                For the description of the whole {source}. A clip has its own
                times in{" "}
                <button className="text-link" onClick={onPost}>
                  Post
                </button>
              </>
            )}
          </p>
        </div>
      )}
    </>
  );
}

/** Says what goes on. Only a model takes long enough to stop it. */
function Working({ tools }: { tools: ChapterTools }) {
  return (
    <>
      <span role="status">
        <LoaderCircle size={14} className="spin" aria-hidden="true" />
        {tools.busy === "ai" ? "Your AI model reads it…" : "Finding chapters…"}
      </span>
      {tools.busy === "ai" && (
        <button className="text-link" onClick={tools.stop}>
          Stop
        </button>
      )}
    </>
  );
}

/** When a chapter begins, and what it is about. */
function Row({
  chapter: { id, time, title },
  index,
  isCurrent,
  isTyping,
  tools,
  seek,
}: {
  chapter: Chapter;
  index: number;
  isCurrent: boolean;
  /** Somebody wants to change its title now. */
  isTyping: boolean;
  tools: ChapterTools;
  seek: (time: number) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const type = useEffectEvent(() => {
    field.current?.focus();
    field.current?.select();
    tools.settle();
  });
  useEffect(() => {
    if (isTyping) type();
  }, [isTyping]);
  return (
    <li className={styles.row} data-current={isCurrent || undefined}>
      <button
        className={styles.time}
        aria-label={`Go to ${formatTime(time)}`}
        onClick={() => seek(time)}
      >
        {formatTime(time)}
      </button>
      <textarea
        ref={field}
        dir="auto"
        rows={1}
        aria-label={`Chapter ${index + 1}`}
        value={title}
        placeholder={nameOfChapter("", index)}
        maxLength={PROJECT_LIMITS.chapterTitleCharacters}
        onChange={(event) => tools.rename(id, event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
      <div className={styles.controls}>
        {/* The first one always begins with the video. */}
        {index > 0 && (
          <button
            className="text-link"
            aria-label={`Begin here: chapter ${index + 1}`}
            title="Begin this chapter with the words at the playhead"
            onClick={() => tools.beginHere(id)}
          >
            <ArrowLeftToLine size={13} aria-hidden="true" /> Begin here
          </button>
        )}
        <button
          className="text-link"
          aria-label={`Remove chapter ${index + 1}`}
          onClick={() => tools.remove(id)}
        >
          <Trash2 size={13} aria-hidden="true" /> Remove
        </button>
      </div>
    </li>
  );
}

function Empty({
  hasCaptions,
  tools,
  onCaptions,
  onAi,
}: {
  hasCaptions: boolean;
  tools: ChapterTools;
  onCaptions: () => void;
  onAi: () => void;
}) {
  const [isPasting, setIsPasting] = useState(false);
  if (isPasting)
    return <PasteList tools={tools} onClose={() => setIsPasting(false)} />;
  return (
    <div className="panel-empty">
      <TableOfContents size={30} aria-hidden="true" />
      <h3>Show people around.</h3>
      <p>
        With chapters, people find what they came for. YouTube, Spotify and
        podcast apps show them.
      </p>
      {hasCaptions ? (
        <>
          {tools.busy ? (
            <div className={styles.working}>
              <Working tools={tools} />
            </div>
          ) : (
            <>
              <button
                className="button primary"
                onClick={() => tools.find("device")}
              >
                <Sparkles size={15} aria-hidden="true" /> Find chapters
              </button>
              <button className="button secondary" onClick={onAi}>
                Find with AI
              </button>
            </>
          )}
          <p>
            ClipRune finds them on your device, in what is said. AI gets your
            captions through OpenRouter.
          </p>
        </>
      ) : (
        <>
          <button className="button primary" onClick={onCaptions}>
            <Captions size={15} aria-hidden="true" /> Get captions
          </button>
          <p>ClipRune finds chapters in what is said.</p>
        </>
      )}
      <button className="text-link" onClick={tools.write}>
        <Plus size={14} aria-hidden="true" /> Add one at the playhead
      </button>
      <button className="text-link" onClick={() => setIsPasting(true)}>
        Or paste a list
      </button>
    </div>
  );
}

/** For whoever has written them down before, such as below a video. */
function PasteList({
  tools,
  onClose,
}: {
  tools: ChapterTools;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [isUseless, setIsUseless] = useState(false);
  return (
    <form
      className={styles.paste}
      onSubmit={(event) => {
        event.preventDefault();
        setIsUseless(!tools.read(text));
      }}
    >
      <label htmlFor="chapter-list">Your list of chapters</label>
      <textarea
        id="chapter-list"
        autoFocus
        rows={8}
        dir="auto"
        value={text}
        placeholder={"00:00 Intro\n01:06 Pricing\n02:18 Hiring"}
        onChange={(event) => {
          setText(event.target.value);
          setIsUseless(false);
        }}
      />
      {isUseless && (
        <p className="error-text" role="alert">
          No row has a time that is in here, such as 01:06.
        </p>
      )}
      <p className="hint">
        As it is in the description of a video. Other rows are left out.
      </p>
      <div className="button-row">
        <button type="button" className="button secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="button primary" disabled={!text.trim()}>
          Use this list
        </button>
      </div>
    </form>
  );
}
