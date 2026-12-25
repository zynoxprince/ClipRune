"use client";
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import { Heading, Trash2, Type } from "lucide-react";
import { canShowPeople } from "@/lib/behind-people";
import { untranslated } from "@/lib/caption-languages";
import { graphemes } from "@/lib/caption-layout";
import { chapterStops } from "@/lib/chapters";
import { clipIn, shownLanguage } from "@/lib/clip-languages";
import { outputTimeAt } from "@/lib/cuts";
import { endAfter, longestStay, secondsOnScreen } from "@/lib/cutaways";
import type { LanguageName } from "@/lib/languages";
import { contrastInk } from "@/lib/overlay-render";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  fewSeconds,
  isWhole,
  largestSize,
  lookOf,
  SHORTEST_TEXT,
  STICKERS,
  TEXT_LOOKS,
  TEXT_SIZE,
  textFrom,
  visibleTexts,
  withLook,
} from "@/lib/text-overlays";
import { drawTexts, isSticker, standing } from "@/lib/text-render";
import { formatTime } from "@/lib/transcript";
import { linesOfTexts } from "@/lib/translate-clips";
import { captionsIn } from "@/lib/translation-edits";
import type {
  CaptionLanguage,
  Clip,
  ClipWords,
  Project,
  TextOverlay,
  VisualSettings,
} from "@/lib/types";
import { PeopleNews } from "./behind-controls";
import { Choice, ColorRow, FontChoice, Slider } from "./controls";
import { useFonts } from "./frame-thumb";
import { ItemControls } from "./item-controls";
import { TitleControls, titleStay } from "./title-controls";
import { TITLE, type TextTools } from "./use-texts";
import { FirstWords, WordsLanguage, wordsIn } from "./words-language";
import list from "./clip-items.module.css";
import inspector from "./inspector.module.css";
import styles from "./text-panel.module.css";

/** Seconds; what stays longer is usually there for the whole clip. */
const LONGEST_STAY = 30;
const COLORS = [
  { value: "#ffffff", name: "White" },
  { value: "#12180f", name: "Black" },
  { value: "#ffd166", name: "Yellow" },
];

/** Everything that is written on a clip, apart from what is said in it. */
export function TextPanel({
  project,
  clip,
  time,
  tools,
  update,
  onWrite,
  onShow,
  onTranslate,
  notify,
  scope,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  clip?: Clip;
  time: number;
  tools: TextTools;
  update: (changes: Partial<VisualSettings>) => void;
  /** Writes on the clip, in one of its languages. */
  onWrite: (words: ClipWords, language?: CaptionLanguage) => void;
  /** Opens a text and goes to where it is seen. */
  onShow: (id: string) => void;
  onTranslate: (language: LanguageName) => void;
  notify: (message: string) => void;
  /** Chooses for which clips the look of the title changes. */
  scope: ReactNode;
}) {
  const heading = (
    <div className="control-heading">
      <h3>Put it in words.</h3>
      <p>Titles, notes and emoji, at any moment and place.</p>
    </div>
  );
  if (!clip)
    return (
      <>
        {heading}
        <p className="hint">Select a clip to write on it.</p>
      </>
    );
  const language = shownLanguage(project);
  const seen = clipIn(clip, language);
  const texts = visibleTexts(seen);
  // One of them is always open: the title, unless it is one of the others.
  const opened = texts.find(({ id }) => id === tools.opened);
  const headline = seen.headline?.trim();
  const missing = language
    ? untranslated(linesOfTexts(clip), language).length
    : 0;
  return (
    <>
      {heading}
      <WordsLanguage
        label="Titles and texts in"
        project={project}
        value={language ?? "original"}
        onChange={(language) => update(captionsIn(project, language))}
      />
      {language && missing > 0 && (
        <p className="hint">
          {missing === 1 ? "One of them has" : `${missing} of them have`} no{" "}
          {language} yet.{" "}
          <button className="text-link" onClick={() => onTranslate(language)}>
            Translate {missing === 1 ? "it" : "them"}
          </button>
        </p>
      )}
      <button className="button secondary full" onClick={() => tools.add()}>
        <Type size={15} aria-hidden="true" /> Add text
      </button>
      <div className={styles.stickers} role="group" aria-label="Add an emoji">
        {STICKERS.map((emoji) => (
          <button
            key={emoji}
            aria-label={`Add ${emoji}`}
            onClick={() => tools.add(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      <p className="hint">
        They start at the playhead. Drag them on the picture to place them, and
        on the timeline to move them in time.
      </p>
      <div className={inspector.links}>
        {canShowPeople(project) && (
          <button
            className="text-link"
            onClick={() => tools.add(undefined, true)}
          >
            Put big letters behind people
          </button>
        )}
        {!!chapterStops(project, clip).length && (
          <button className="text-link" onClick={tools.addChapters}>
            Add the titles of its chapters
          </button>
        )}
      </div>
      <ul className={list.list} aria-label="Text in this clip">
        <li className={opened ? "" : list.open}>
          <button
            className={list.item}
            aria-expanded={!opened}
            onClick={() => tools.open(TITLE)}
          >
            <i aria-hidden="true">
              <Heading size={18} />
            </i>
            <span>
              <strong dir="auto">{headline || "On-screen title"}</strong>
              <small>
                {headline
                  ? `Title · ${titleStay(project).toLowerCase()}`
                  : "What people read first"}
              </small>
            </span>
          </button>
          {!opened && (
            <ItemControls inView={tools.opened === TITLE}>
              <TitleControls
                project={project}
                clip={clip}
                update={update}
                onWrite={(words) => onWrite(words, language)}
                scope={scope}
              />
            </ItemControls>
          )}
        </li>
        {texts.map((item) => (
          <li key={item.id} className={opened === item ? list.open : ""}>
            <button
              className={list.item}
              aria-expanded={opened === item}
              onClick={() =>
                opened === item ? tools.open(undefined) : onShow(item.id)
              }
            >
              <Mark item={item} accent={project.accent} />
              <span>
                <strong dir="auto">{item.text.trim() || "No words yet"}</strong>
                <small>
                  {isWhole(item, clip)
                    ? "Whole clip"
                    : `${formatTime(outputTimeAt(clip, item.start), true)} · ${secondsOnScreen(clip, item).toFixed(1)} s`}
                </small>
              </span>
            </button>
            {opened === item && (
              <TextControls
                project={project}
                clip={clip}
                item={item}
                time={time}
                tools={tools}
                notify={notify}
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Tells texts apart in a list, by the look that they have. */
function Mark({ item, accent }: { item: TextOverlay; accent: string }) {
  const words = item.text.trim();
  if (isSticker(words)) return <i aria-hidden="true">{graphemes(words)[0]}</i>;
  const color = item.color === "accent" ? accent : item.color;
  return (
    <i
      aria-hidden="true"
      style={
        item.style === "box"
          ? { background: color, color: contrastInk(color) }
          : { background: "#4d6354", color }
      }
    >
      T
    </i>
  );
}

function TextControls({
  project,
  clip,
  item,
  time,
  tools,
  notify,
}: {
  project: Project;
  clip: Clip;
  /** As it is seen in the language of the clip. */
  item: TextOverlay;
  time: number;
  tools: TextTools;
  notify: (message: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const colorId = useId();
  const { writing } = tools;
  useEffect(() => {
    if (!writing) return;
    field.current?.focus();
    field.current?.select();
  }, [writing]);
  const change = (changes: Partial<TextOverlay>) =>
    void tools.change(item.id, changes);
  const language = shownLanguage(project);
  const { text: first = "" } =
    clip.texts?.find(({ id }) => id === item.id) ?? {};
  const sticker = isSticker(item.text);
  const whole = isWhole(item, clip);
  const seconds = secondsOnScreen(clip, item);
  const look = lookOf(item);
  return (
    <ItemControls>
      {language && <FirstWords>{first}</FirstWords>}
      <textarea
        ref={field}
        aria-label="Text on the picture"
        dir="auto"
        rows={2}
        maxLength={PROJECT_LIMITS.textCharacters}
        {...wordsIn(language, first, "Write something")}
        value={
          language
            ? (clip.translated?.[language]?.texts?.[item.id] ?? "")
            : first
        }
        onBlur={tools.settle}
        onKeyDown={(event) => {
          // Gives the keyboard back to the shortcuts.
          if (event.key === "Escape") event.currentTarget.blur();
        }}
        onChange={(event) => {
          tools.settle();
          tools.say(item.id, event.target.value);
        }}
      />
      {!sticker && (
        <>
          <div className={styles.looks} role="group" aria-label="Look">
            {TEXT_LOOKS.map((option) => (
              <button
                key={option.id}
                aria-pressed={look === option}
                onClick={() => change(withLook(item, option.look))}
              >
                <LookSample
                  project={project}
                  name={option.name}
                  look={option.look}
                />
              </button>
            ))}
          </div>
          <label className="field-label" htmlFor={colorId}>
            Color
          </label>
          <ColorRow
            id={colorId}
            colors={[
              {
                value: "accent",
                color: project.accent,
                name: "The accent color",
              },
              ...COLORS,
            ]}
            value={item.color}
            shown={item.color === "accent" ? project.accent : item.color}
            onChange={(color) => change({ color })}
          />
        </>
      )}
      <Slider
        label="Size"
        value={item.size}
        min={TEXT_SIZE.min}
        max={Math.max(item.size, largestSize(item.text))}
        step={0.5}
        onChange={(size) => change({ size })}
      />
      {!whole && (
        <Slider
          label="Stays for"
          value={Math.round(seconds * 10) / 10}
          min={SHORTEST_TEXT}
          max={Math.max(
            Math.ceil(seconds * 10) / 10,
            Math.floor(longestStay(clip, [item], item.id, LONGEST_STAY) * 10) /
              10,
          )}
          step={0.1}
          text={`${seconds.toFixed(1)} s`}
          onChange={(stay) => change({ end: endAfter(clip, item.start, stay) })}
        />
      )}
      <label className={`check-row ${styles.whole}`}>
        <input
          type="checkbox"
          checked={whole}
          onChange={(event) =>
            change(
              event.target.checked
                ? { start: clip.start, end: clip.end }
                : fewSeconds(clip, time),
            )
          }
        />
        Show it in the whole clip
      </label>
      {canShowPeople(project) && (
        <label className={`check-row ${styles.whole}`}>
          <input
            type="checkbox"
            checked={!!item.behind}
            onChange={(event) =>
              change({ behind: event.target.checked || undefined })
            }
          />
          Behind people, who cover it then
        </label>
      )}
      {item.behind && <PeopleNews />}
      <details className={inspector.details}>
        <summary>
          {sticker ? "Place and motion" : "Font, place and motion"}
        </summary>
        {!sticker && (
          <>
            <FontChoice<"captions">
              value={item.font ?? "captions"}
              other={{ value: "captions", label: "Like captions" }}
              onChange={(font) =>
                change({ font: font === "captions" ? undefined : font })
              }
            />
            <span className="field-label">Letters</span>
            <Choice<TextOverlay["style"]>
              label="Letters"
              value={item.style}
              options={[
                { value: "box", label: "On a box" },
                { value: "outline", label: "Outline" },
                { value: "shadow", label: "Shadow" },
              ]}
              onChange={(style) => change({ style })}
            />
            <span className="field-label">Lines</span>
            <Choice<NonNullable<TextOverlay["align"]>>
              label="Lines"
              value={item.align ?? "center"}
              options={[
                { value: "left", label: "Left" },
                { value: "center", label: "Center" },
                { value: "right", label: "Right" },
              ]}
              onChange={(align) => change({ align })}
            />
          </>
        )}
        <span className="field-label">Entrance</span>
        <Choice<NonNullable<TextOverlay["animation"]>>
          label="Entrance"
          value={item.animation ?? "none"}
          options={[
            { value: "none", label: "None" },
            { value: "pop", label: "Pop" },
            { value: "fade", label: "Fade" },
            { value: "rise", label: "Rise" },
            ...(sticker ? [] : [{ value: "type", label: "Type" } as const]),
          ]}
          onChange={(animation) => change({ animation })}
        />
        <Slider
          label="Tilt"
          value={item.angle ?? 0}
          min={Math.min(-45, item.angle ?? 0)}
          max={Math.max(45, item.angle ?? 0)}
          unit="°"
          onChange={(angle) => change({ angle })}
        />
        <Slider
          label="Left–right"
          value={item.x}
          min={0}
          max={100}
          onChange={(x) => change({ x })}
        />
        <Slider
          label="Up–down"
          value={item.y}
          min={0}
          max={100}
          onChange={(y) => change({ y })}
        />
      </details>
      <div className={list.actions}>
        {!whole && (
          <button
            className="text-link"
            onClick={() => {
              const range = textFrom(clip, item, time);
              if (range) change(range);
              else notify("Move the playhead to where the text should begin.");
            }}
          >
            Start at the playhead
          </button>
        )}
        {project.clips.length > 1 && (
          <button
            className="text-link"
            onClick={() => tools.copyToAll(item.id)}
          >
            Add it to every clip
          </button>
        )}
        <button className="text-link" onClick={() => tools.remove(item.id)}>
          <Trash2 size={12} aria-hidden="true" /> Remove
        </button>
      </div>
    </ItemControls>
  );
}

const SAMPLE = { width: 160, height: 80 };
/** A look with its own name for a text, drawn as in the video. */
function LookSample({
  project: { accent, captionFont },
  name,
  look,
}: {
  project: Project;
  name: string;
  look: (typeof TEXT_LOOKS)[number]["look"];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { font = captionFont ?? "auto" } = look;
  const fontRevision = useFonts(font === "auto" ? [] : [[font, name]]);
  const texts = useMemo(
    () =>
      standing([
        {
          ...{ id: name, text: name, start: 0, end: 2, x: 50, y: 50, size: 16 },
          ...look,
        },
      ]),
    [name, look],
  );
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const { width, height } = context.canvas;
    context.clearRect(0, 0, width, height);
    drawTexts(
      context,
      { accent, captionFont, aspect: "9:16" },
      texts,
      { start: 0, end: 2 },
      1,
      width,
      height,
    );
  }, [texts, accent, captionFont, fontRevision]);
  return <canvas ref={canvas} role="img" aria-label={name} {...SAMPLE} />;
}
