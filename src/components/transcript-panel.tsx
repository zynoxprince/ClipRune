"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Captions,
  CaseSensitive,
  Download,
  Ellipsis,
  FileText,
  Languages,
  Plus,
  Replace,
  Scissors,
  Search,
  SpellCheck,
  Sparkles,
  TableOfContents,
  Trash2,
  Upload,
  Users,
  WrapText,
  X,
} from "lucide-react";
import { PROJECT_LIMITS, transcriptLimitError } from "@/lib/project-limits";
import { download, safeName } from "@/lib/media";
import { plainTranscript } from "@/lib/plain-transcript";
import { isShort } from "@/lib/clip-finder";
import { uncaptioned } from "@/lib/excerpts";
import { cuesIn, translate } from "@/lib/caption-languages";
import {
  beginningAt,
  chaptersByCaption,
  chaptersOf,
  nameOfChapter,
} from "@/lib/chapters";
import { languagesIn } from "@/lib/clip-languages";
import { hasHindiLetters } from "@/lib/hindi";
import { languageCode, type LanguageName } from "@/lib/languages";
import { nameStretches } from "@/lib/project-videos";
import { countMatches, replaceInCues } from "@/lib/replace-text";
import { wordsOf } from "@/lib/sentences";
import {
  formatLength,
  formatTime,
  reflowCues,
  serializeSubtitles,
  splitCue,
} from "@/lib/transcript";
import { speakerAround } from "@/lib/speakers";
import {
  resolveTranscriptSelection,
  type TranscriptSelection,
} from "@/lib/transcript-selection";
import {
  sourceWord,
  uid,
  type CaptionLanguage,
  type Cue,
  type Project,
} from "@/lib/types";
import { SecondsField } from "./controls";
import { goOnAt } from "./go-on-at";
import { Menu } from "./menu";
import { SpeakerList, SPEAKERS_ID, speakerNameId } from "./speaker-list";
import { SpeakerMenu, useSpeakerMenus } from "./speaker-menu";
import { TranscriptLanguage } from "./transcript-language";
import type { Suggestion } from "./use-corrections";
import { useMedia } from "./use-media";
import selectionStyles from "./transcript-selection.module.css";
import styles from "./transcript-panel.module.css";

const PAGE = 50;
/** Nobody gets lost among so many captions. */
const FEW = 8;
/** Words. More of them at once cover too much of the picture. */
const LONG_CAPTION = 12;
/** There is no room in these windows for more that stays above the captions. */
const SHORT = "(max-height: 820px)";
const NOTHING: TranscriptSelection = { startId: null, endId: null };
const NONE: ReadonlySet<string> = new Set();
const showCurrent = (list: HTMLElement | null) =>
  list?.querySelector("[data-near]")?.scrollIntoView({ block: "nearest" });

export function TranscriptPanel({
  project,
  time,
  playing,
  listsSpeakers,
  onListSpeakers,
  language: shown,
  onLanguage,
  onRemoveLanguage,
  seek,
  onPlayFrom,
  update,
  notify,
  suggest,
  onTranscript,
  onListen,
  onFindClips,
  onUseAll,
  onTranslate,
  onLatin,
  onCorrect,
  onCreateClip,
  onChapter,
  onOpenChapter,
  onCaptions,
  hearing,
}: {
  project: Project;
  time: number;
  playing: boolean;
  /** The video is transcribed right now. */
  hearing?: {
    /** Before that, a speech model may have to come first. */
    hasBegun: boolean;
    /** The last words so far. */
    heard: string;
    findsClips: boolean;
  };
  /** Shows who talks, to give them names and colors. */
  listsSpeakers: boolean;
  onListSpeakers: (shown: boolean) => void;
  /** What captions say here, and in what language they are changed. */
  language: CaptionLanguage;
  onLanguage: (language: CaptionLanguage) => void;
  onRemoveLanguage: (language: LanguageName) => void;
  seek: (time: number) => void;
  onPlayFrom: (start: number, end: number) => void;
  update: (changes: Partial<Project>) => void;
  notify: (
    message: string,
    undoLabel?: string,
    offer?: Suggestion["offer"],
  ) => void;
  /** What goes well with something that was corrected by hand. */
  suggest: (before: string, after: string) => Suggestion | undefined;
  onTranscript: () => void;
  /** Transcribe what has no captions yet; needs the video. */
  onListen?: () => void;
  /** Looks for clips in the captions, or gets those from the video first. */
  onFindClips?: () => void;
  /** Makes one clip of everything. */
  onUseAll: () => void;
  /** Adds a language, or what is missing of it. */
  onTranslate: (language?: LanguageName) => void;
  /** Writes Hindi with Latin letters. */
  onLatin: () => void;
  /** Compares the captions with names, or with what was read. */
  onCorrect: () => void;
  onCreateClip: (start: number, end: number, title: string) => void | boolean;
  /** Lets a chapter begin at a moment. */
  onChapter: (time: number) => void;
  /** Goes to one of them, to change it. */
  onOpenChapter: (id: string) => void;
  /** Goes to where captions can show who talks. */
  onCaptions: () => void;
}) {
  const { cues, duration } = project;
  const language = shown === "original" ? undefined : shown;
  const languages = languagesIn(project);
  const speakers = useSpeakerMenus(project, update, (speaker) => {
    onListSpeakers(true);
    goOnAt(speaker === undefined ? SPEAKERS_ID : speakerNameId(speaker));
  });
  const [search, setSearch] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState(NOTHING);
  /** What was corrected among what was found, even if it is found no more. */
  const [kept, setKept] = useState<ReadonlySet<string>>(NONE);
  /** The caption that somebody works on, which shows all that can be done. */
  const [opened, setOpened] = useState<string>();
  /** The caption that somebody is typing in, and what it said before. */
  const typed = useRef<{ id: string; text: string }>(undefined);
  /** With the list of speakers, captions are only about who says them. */
  const brief = listsSpeakers && !selection.startId && !selection.endId;
  const short = useMedia(SHORT);
  const list = useRef<HTMLDivElement>(null);
  const range = useMemo(
    () => resolveTranscriptSelection(cues, selection, duration),
    [cues, duration, selection],
  );
  const selecting = !!selection.startId || !!selection.endId;
  const shows = brief ? undefined : opened;
  const selectedCueIds = useMemo(
    () => new Set(range?.cues.map((cue) => cue.id)),
    [range],
  );
  const startCue = cues.find(
    (cue) => cue.id === (range?.startId ?? selection.startId),
  );
  const endCue = cues.find(
    (cue) => cue.id === (range?.endId ?? selection.endId),
  );
  /** From now on, it is about a clip and not about a caption. */
  const choose = (next: Partial<TranscriptSelection>) => {
    setOpened(undefined);
    setSelection({
      startId: startCue?.id ?? null,
      endId: endCue?.id ?? null,
      ...next,
    });
  };
  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    const says = (text = "") => text.toLowerCase().includes(query);
    return cues
      .map((cue, index) => ({ cue, index }))
      .filter(
        ({ cue }) =>
          !query ||
          kept.has(cue.id) ||
          says(cue.text) ||
          (!!language && says(cue.translated?.[language])),
      );
  }, [cues, search, kept, language]);
  const headings = useMemo(
    () => chaptersByCaption(chaptersOf(project), project.cues),
    [project],
  );
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = matches.slice(currentPage * PAGE, (currentPage + 1) * PAGE);
  const current = matches.findIndex(
    ({ cue }) => time >= cue.start && time < cue.end,
  );
  // Nobody says anything there now and then, so the next one has to do.
  const coming = matches.findIndex(({ cue }) => time < cue.end);
  const near = coming < 0 ? matches.length - 1 : coming;
  function goToPage(next: number) {
    setPage(Math.max(0, Math.min(next, pageCount - 1)));
    if (list.current) list.current.scrollTop = 0;
  }
  // Read along while playing, but never pull the list from under a cursor.
  const following = playing && current >= 0;
  const [followed, setFollowed] = useState(-1);
  if (following && followed !== current) {
    setFollowed(current);
    setPage(Math.floor(current / PAGE));
  }
  useEffect(() => {
    if (following && !list.current?.contains(document.activeElement))
      showCurrent(list.current);
  }, [following, followed]);

  function updateCues(next: Cue[]) {
    const problem = transcriptLimitError(next);
    setError(problem ?? "");
    if (!problem) update({ cues: next });
  }
  /** Changes what a caption says, in the language that is seen here. */
  function write(id: string, text: string) {
    // What somebody types in stays, even if the search finds it no more.
    if (search.trim() && !kept.has(id)) setKept(new Set([...kept, id]));
    updateCues(
      cues.map((cue) =>
        cue.id !== id
          ? cue
          : language
            ? translate(cue, language, text)
            : { ...cue, text },
      ),
    );
  }
  const changeCue = (id: string, changes: Partial<Cue>) =>
    cues.map((cue) => (cue.id === id ? { ...cue, ...changes } : cue));
  function addCaption() {
    const start = Math.max(0, Math.min(time, duration - 0.1));
    const speaker = speakerAround(cues, start);
    const id = uid();
    updateCues(
      [
        ...cues,
        {
          id,
          start,
          end: Math.min(start + 2, duration),
          text: "New caption",
          ...(speaker !== undefined && { speaker }),
        },
      ].sort((a, b) => a.start - b.start),
    );
    setSearch("");
    setOpened(id);
  }
  function splitCaption(cue: Cue) {
    const parts = splitCue(cue, time);
    if (!parts) return;
    parts[1].id = uid();
    updateCues(cues.flatMap((entry) => (entry.id === cue.id ? parts : entry)));
  }

  /** Videos that have come in after the others got their captions. */
  const waiting = useMemo(() => uncaptioned(project), [project]);
  const hasLong = useMemo(
    () => cues.some((cue) => wordsOf(cue.text).length > LONG_CAPTION),
    [cues],
  );
  const isHindi = useMemo(
    () => cues.some(({ text }) => hasHindiLetters(text)),
    [cues],
  );
  /** Without any clips, those of a short video are not worth looking for. */
  const isWhole = !project.clips.length && isShort(project);
  /** All that is missing is what is said. */
  const listenOnly = isWhole || !!project.clips.length ? onListen : undefined;
  const speakerList = listsSpeakers && !!cues.length && (
    <SpeakerList
      project={project}
      time={time}
      playing={playing}
      update={update}
      notify={notify}
      onPlayFrom={onPlayFrom}
      onStop={() => seek(time)}
      onCaptions={onCaptions}
      onClose={() => onListSpeakers(false)}
    />
  );
  return (
    <>
      {!!cues.length && (
        <div className={styles.tools}>
          <div className="search-box">
            <Search size={14} aria-hidden="true" />
            <input
              aria-label="Search transcript"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setKept(NONE);
                goToPage(0);
              }}
              placeholder={`Search ${cues.length.toLocaleString("en-US")} ${cues.length === 1 ? "caption" : "captions"}…`}
            />
          </div>
          <Menu
            label="More for captions"
            groups={[
              {
                items: [
                  {
                    label: "Translate captions",
                    detail: "Into another language, or two at once",
                    Icon: Languages,
                    run: () => onTranslate(),
                  },
                  {
                    label: "Correct misheard words",
                    detail: "Compares them with names or a script",
                    Icon: SpellCheck,
                    run: onCorrect,
                  },
                  {
                    label: "Who is talking",
                    detail: "Names and colors for everybody",
                    Icon: Users,
                    checked: listsSpeakers,
                    toggles: true,
                    run: () => onListSpeakers(!listsSpeakers),
                  },
                  {
                    label: "Find and replace",
                    Icon: Replace,
                    checked: replacing,
                    toggles: true,
                    run: () => setReplacing(!replacing),
                  },
                ],
              },
              {
                items: [
                  {
                    label: "Add caption at playhead",
                    Icon: Plus,
                    run: addCaption,
                  },
                  hasLong && {
                    label: "Shorten long captions",
                    detail: "Their times are estimated then",
                    Icon: WrapText,
                    run: () =>
                      updateCues(
                        reflowCues(cues).map((cue) => ({ ...cue, id: uid() })),
                      ),
                  },
                  {
                    label: waiting.length
                      ? "Add more captions"
                      : "Replace all captions",
                    detail: "Transcribe again, or use a file",
                    Icon: Upload,
                    run: onTranscript,
                  },
                ],
              },
              {
                title: "Download the whole transcript",
                items: transcriptFiles(project, language).map(
                  ({ type, about, save }) => ({
                    label: `As ${type}`,
                    detail: about,
                    Icon: type === "TXT" ? CaseSensitive : Download,
                    run: save,
                  }),
                ),
              },
            ]}
          >
            <Ellipsis size={18} aria-hidden="true" />
          </Menu>
        </div>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {replacing && (
        <ReplaceBar
          cues={cues}
          language={language}
          find={search}
          onClose={() => setReplacing(false)}
          onReplace={(next, count, replacement) => {
            updateCues(next);
            // Only what was said can be a name that was misheard.
            const { message, offer } = (!language &&
              suggest(search, replacement)) || {
              message: "Undo to go back.",
              offer: undefined,
            };
            notify(
              `Replaced ${count} ${count === 1 ? "match" : "matches"}. ${message}`,
              undefined,
              offer,
            );
          }}
        />
      )}
      {(!!language || !!languages.length) && !!cues.length && (
        <TranscriptLanguage
          cues={cues}
          languages={languages}
          language={shown}
          onChange={onLanguage}
          onTranslate={onTranslate}
          onRemove={onRemoveLanguage}
        />
      )}
      {!short && speakerList}
      {waiting.length > 0 && onListen && !brief && (
        <p className={styles.waiting}>
          {nameStretches(project, waiting).subject} no captions yet.{" "}
          <button className="text-link" onClick={onListen}>
            Add them
          </button>
        </p>
      )}
      {isHindi && !language && !brief && (
        <button className={`text-link ${styles.reflow}`} onClick={onLatin}>
          Write it in Latin letters (Hinglish)
        </button>
      )}
      {/* Whoever has some knows where they come from. */}
      {!!cues.length && !project.clips.length && !selecting && onFindClips && (
        <div className={styles.next}>
          {isWhole ? (
            <>
              <button className="button primary full" onClick={onUseAll}>
                <Scissors size={15} aria-hidden="true" /> Use all of it as one
                clip
              </button>
              <button className="text-link" onClick={onFindClips}>
                Or find clips in it
              </button>
            </>
          ) : (
            <button className="button primary full" onClick={onFindClips}>
              <Sparkles size={15} aria-hidden="true" /> Find clips
            </button>
          )}
        </div>
      )}
      <div className={`${styles.area} ${selecting ? styles.choosing : ""}`}>
        <div
          className={`transcript-list ${styles.list} ${selecting ? selectionStyles.choosing : ""}`}
          ref={list}
        >
          {short && speakerList}
          {!cues.length && hearing ? (
            <div className="panel-empty">
              <AudioLines size={30} aria-hidden="true" />
              <h3>
                {hearing.hasBegun
                  ? `Listening to your ${sourceWord(project)}…`
                  : "Getting ready to listen…"}
              </h3>
              <p>
                {hearing.findsClips ? "Captions and clips" : "Captions"} show up
                as soon as all of it is heard. You can look around meanwhile.
              </p>
              <button className="text-link" onClick={onTranscript}>
                Use a transcript instead
              </button>
              {hearing.heard && (
                <p className={styles.heard} dir="auto">
                  {hearing.heard}
                </p>
              )}
            </div>
          ) : !cues.length ? (
            <div className="panel-empty">
              <FileText size={30} />
              <h3>Start with the words.</h3>
              <p>
                {!onFindClips
                  ? "Import captions, or paste a transcript."
                  : listenOnly
                    ? `ClipRune listens to your ${sourceWord(project)} and writes its captions. ${isWhole ? "It is short enough to be one clip." : "Or bring a transcript that you have."}`
                    : `ClipRune listens to your ${sourceWord(project)}, writes its captions and suggests clips. Or bring a transcript that you have.`}
              </p>
              {listenOnly ? (
                <button className="button primary" onClick={listenOnly}>
                  <Captions size={15} aria-hidden="true" /> Add captions
                </button>
              ) : (
                onFindClips && (
                  <button className="button primary" onClick={onFindClips}>
                    <Sparkles size={15} aria-hidden="true" /> Transcribe and
                    find clips
                  </button>
                )
              )}
              <button className="button secondary" onClick={onTranscript}>
                Add transcript
              </button>
              {listenOnly && isWhole && (
                <button className="text-link" onClick={onFindClips}>
                  Or find clips in it
                </button>
              )}
              <button className="text-link" onClick={addCaption}>
                <Plus size={14} aria-hidden="true" /> Write a caption yourself
              </button>
            </div>
          ) : (
            visible.flatMap(({ cue, index }, row) => {
              const active = time >= cue.start && time < cue.end;
              const name = `caption ${index + 1}`;
              const says = language
                ? (cue.translated?.[language] ?? "")
                : cue.text;
              // What is found while searching is not everything that is said.
              const begins = search.trim() ? [] : (headings.get(index) ?? []);
              return [
                ...begins.map(({ id, title, index }) => (
                  <h4 key={id} className={styles.heading}>
                    <button
                      title="Change this chapter"
                      onClick={() => onOpenChapter(id)}
                    >
                      <TableOfContents size={13} aria-hidden="true" />
                      <span dir="auto">{nameOfChapter(title, index)}</span>
                    </button>
                  </h4>
                )),
                <div
                  key={cue.id}
                  data-near={currentPage * PAGE + row === near || undefined}
                  className={`${styles.cue} ${selectionStyles.caption} ${shows === cue.id ? styles.opened : ""} ${active ? styles.current : ""} ${selectedCueIds.has(cue.id) ? selectionStyles.selectedCue : ""}`}
                  onFocus={() => setOpened(cue.id)}
                  onClick={() => setOpened(cue.id)}
                >
                  <div className={selectionStyles.cueHeader}>
                    <button
                      className={styles.time}
                      onClick={() => seek(cue.start)}
                      aria-label={`Seek to ${formatTime(cue.start)}`}
                    >
                      {formatTime(cue.start, true)}
                    </button>
                    {(listsSpeakers || !!speakers.known.length) && (
                      <SpeakerMenu
                        id={cue.id}
                        label={`Who talks at ${formatTime(cue.start, true)}`}
                        speaker={cue.speaker}
                        known={speakers.known}
                        reach={speakers.reachOf(cue.id, index)}
                        {...speakers.actions}
                      />
                    )}
                    {!brief && (
                      <div
                        className={selectionStyles.boundaries}
                        // They are not about the caption that they stand on.
                        onFocus={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          aria-label={`Start clip at ${name}`}
                          title="A clip starts with this caption"
                          aria-pressed={startCue?.id === cue.id}
                          onClick={() => choose({ startId: cue.id })}
                        >
                          Start clip
                        </button>
                        <button
                          aria-label={`End clip at ${name}`}
                          title="A clip ends with this caption"
                          aria-pressed={endCue?.id === cue.id}
                          onClick={() => choose({ endId: cue.id })}
                        >
                          End clip
                        </button>
                      </div>
                    )}
                  </div>
                  {language && !brief && (
                    <p className={styles.said} dir="auto">
                      {cue.text}
                    </p>
                  )}
                  <textarea
                    dir="auto"
                    aria-label={
                      language
                        ? `Caption ${index + 1} in ${language}`
                        : `Caption ${index + 1}`
                    }
                    value={says}
                    placeholder={language && `Not in ${language} yet`}
                    maxLength={PROJECT_LIMITS.captionCharacters}
                    rows={Math.min(8, Math.max(1, Math.ceil(says.length / 32)))}
                    onFocus={() => {
                      // It can also be the whole window that is back.
                      if (!language && typed.current?.id !== cue.id)
                        typed.current = cue;
                    }}
                    onBlur={({ target }) => {
                      const before = typed.current;
                      if (!before || document.activeElement === target) return;
                      typed.current = undefined;
                      const { message, offer } =
                        suggest(before.text, cue.text) ?? {};
                      if (message) notify(message, undefined, offer);
                    }}
                    onChange={(event) => write(cue.id, event.target.value)}
                  />
                  {shows === cue.id && (
                    <div className={styles.controls}>
                      <strong aria-hidden="true">Caption {index + 1}</strong>
                      <SecondsField
                        label={`Caption ${index + 1} start seconds`}
                        value={cue.start}
                        min={0}
                        max={cue.end - 0.01}
                        valid={(next) => next >= 0 && next < cue.end}
                        onChange={(start) =>
                          update({
                            cues: changeCue(cue.id, { start }).sort(
                              (a, b) => a.start - b.start,
                            ),
                          })
                        }
                      />
                      <span aria-hidden="true">→</span>
                      <SecondsField
                        label={`Caption ${index + 1} end seconds`}
                        value={cue.end}
                        min={cue.start + 0.01}
                        max={duration}
                        valid={(next) => next > cue.start && next <= duration}
                        onChange={(end) =>
                          update({ cues: changeCue(cue.id, { end }) })
                        }
                      />
                      <button
                        className="icon-button"
                        aria-label={`Split ${name} at playhead`}
                        title="Split at the playhead; words are divided proportionally"
                        disabled={
                          time <= cue.start ||
                          time >= cue.end ||
                          wordsOf(cue.text).length < 2
                        }
                        onClick={() => splitCaption(cue)}
                      >
                        <Scissors size={13} />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Delete ${name}`}
                        title="Delete this caption"
                        onClick={() =>
                          updateCues(
                            cues.filter((entry) => entry.id !== cue.id),
                          )
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>,
              ];
            })
          )}
        </div>
      </div>
      {selecting && !brief && (
        <section
          className={selectionStyles.selection}
          aria-label="Transcript clip selection"
        >
          <div className={selectionStyles.selectionHeading}>
            <Scissors size={13} aria-hidden="true" />
            <span>Clip from transcript</span>
            <button
              aria-label="Clear transcript clip selection"
              onClick={() => setSelection(NOTHING)}
            >
              Clear
            </button>
          </div>
          <p>
            <span role="status">
              {range
                ? `${formatTime(range.start, true)} – ${formatTime(range.end, true)} · ${range.cues.length} ${range.cues.length === 1 ? "caption" : "captions"}`
                : startCue
                  ? `Start set at ${formatTime(startCue.start, true)}. Choose an End caption.`
                  : endCue
                    ? `End set at ${formatTime(endCue.end, true)}. Choose a Start caption.`
                    : "The selected captions were removed. Choose Start and End again."}
            </span>
            {startCue && !range && (
              <>
                {" "}
                <button
                  className="text-link"
                  onClick={() => {
                    const before = cues[cues.indexOf(startCue) - 1];
                    onChapter(beginningAt(startCue, before?.end));
                    setSelection(NOTHING);
                  }}
                >
                  Or begin a chapter there
                </button>
              </>
            )}
          </p>
          {range && (
            <>
              {search.trim() && (
                <p>Includes every caption between the boundaries.</p>
              )}
              <div className={selectionStyles.selectionActions}>
                <span>{formatLength(range.end - range.start)} selected</span>
                <button
                  onClick={() => {
                    if (
                      onCreateClip(range.start, range.end, range.title) !==
                      false
                    )
                      setSelection(NOTHING);
                  }}
                >
                  Create clip
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {!!cues.length && (matches.length > FEW || !!search.trim()) && (
        <div className={styles.pages}>
          <span role="status">
            {matches.length
              ? `${currentPage * PAGE + 1}–${Math.min((currentPage + 1) * PAGE, matches.length)} of ${matches.length}`
              : "No captions match your search"}
          </span>
          {matches.length > 0 && (
            <>
              <button
                className="text-link"
                onClick={() => {
                  goToPage(Math.floor(near / PAGE));
                  requestAnimationFrame(() => showCurrent(list.current));
                }}
              >
                At playhead
              </button>
            </>
          )}
          {pageCount > 1 && (
            <>
              <button
                className="icon-button"
                aria-label="Previous caption page"
                disabled={currentPage === 0}
                onClick={() => goToPage(currentPage - 1)}
              >
                ←
              </button>
              <button
                className="icon-button"
                aria-label="Next caption page"
                disabled={currentPage + 1 >= pageCount}
                onClick={() => goToPage(currentPage + 1)}
              >
                →
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

const plainText = (text: string) =>
  new Blob([text], { type: "text/plain;charset=utf-8" });

/** The words of the whole video; an export has those of its clip. */
function transcriptFiles(
  { name, speakers, ...project }: Pick<Project, "name" | "cues" | "speakers">,
  language?: LanguageName,
) {
  const files = {
    TXT: {
      about: "Plain text with times",
      write: (cues: Cue[]) => plainTranscript(cues, { times: true, speakers }),
    },
    SRT: {
      about: "Subtitles for nearly every player",
      write: (cues: Cue[]) => serializeSubtitles(cues),
    },
    VTT: {
      about: "Subtitles for the web, with names",
      write: (cues: Cue[]) =>
        serializeSubtitles(cues, 0, Infinity, true, speakers),
    },
  };
  return Object.entries(files).map(([type, { about, write }]) => ({
    type,
    about,
    save: () =>
      download(
        plainText(write(cuesIn(project.cues, language))),
        [
          safeName(name),
          ...(language ? [languageCode(language)] : []),
          type.toLowerCase(),
        ].join("."),
      ),
  }));
}

/** Changes the searched words everywhere at once. */
function ReplaceBar({
  cues,
  language,
  find,
  onReplace,
  onClose,
}: {
  cues: readonly Cue[];
  /** Only what captions say in this one changes. */
  language?: LanguageName;
  find: string;
  onReplace: (cues: Cue[], count: number, replacement: string) => void;
  onClose: () => void;
}) {
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWords, setWholeWords] = useState(false);
  const options = useMemo(
    () => ({ matchCase, wholeWords, language }),
    [matchCase, wholeWords, language],
  );
  const count = useMemo(
    () => countMatches(cues, find, options),
    [cues, find, options],
  );
  return (
    <form
      className={styles.replace}
      onSubmit={(event) => {
        event.preventDefault();
        if (count)
          onReplace(
            replaceInCues(cues, find, replacement, options).cues,
            count,
            replacement,
          );
      }}
    >
      <div className={styles.replacement}>
        <input
          aria-label="Replace with"
          value={replacement}
          maxLength={PROJECT_LIMITS.captionCharacters}
          placeholder="Replace with…"
          onChange={(event) => setReplacement(event.target.value)}
        />
        <button
          type="button"
          className="icon-button"
          aria-label="Close find and replace"
          title="Close"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={wholeWords}
            onChange={(event) => setWholeWords(event.target.checked)}
          />
          Whole words
        </label>
        <label>
          <input
            type="checkbox"
            checked={matchCase}
            onChange={(event) => setMatchCase(event.target.checked)}
          />
          Match case
        </label>
      </div>
      <button className="button secondary compact full" disabled={!count}>
        {find.trim()
          ? count
            ? `Replace all ${count}`
            : "No matches"
          : "Type what to find above"}
      </button>
    </form>
  );
}
