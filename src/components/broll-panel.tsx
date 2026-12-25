"use client";
import { useEffect, useRef } from "react";
import {
  ImagePlus,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { getImageModel } from "@/lib/ai-models";
import { cutawayOf } from "@/lib/broll-render";
import { getBrollThumb } from "@/lib/broll-store";
import { LONGEST_FILM_SOUND } from "@/lib/clip-sounds";
import {
  cutawaysIn,
  cutawayWord,
  endAfter,
  filmWith,
  longestStay,
  momentOf,
  secondsOnScreen,
  SHORTEST_CUTAWAY,
  sortCutaways,
  startAt,
} from "@/lib/cutaways";
import { VIDEO_FILES } from "@/lib/dropped-file";
import { PICTURE_TYPES } from "@/lib/picture-file";
import { isMissing } from "@/lib/picture-registry";
import { cutawayAxis } from "@/lib/reframe";
import { formatTime } from "@/lib/transcript";
import type { Broll, BrollFilm, BrollFit, Clip, Project } from "@/lib/types";
import { Choice, Slider } from "./controls";
import { ItemControls } from "./item-controls";
import { PreparingFile } from "./preparing";
import type { Settings } from "./settings";
import type { BrollTools } from "./use-broll";
import list from "./clip-items.module.css";
import styles from "./broll-panel.module.css";

/** On phones, this offers the photo library and the camera. */
const FILES = `${PICTURE_TYPES},${VIDEO_FILES}`;
/** Seconds; longer than this, people should see a face again. */
const LONGEST_STAY = 15;
const FITS: { value: BrollFit; label: string; hint: string }[] = [
  {
    value: "cover",
    label: "Fill",
    hint: "Fills the frame. Drag the picture in the preview to choose what is seen.",
  },
  {
    value: "contain",
    label: "Whole",
    hint: "Shows all of it, in front of a soft copy of itself.",
  },
  {
    value: "half",
    label: "Half",
    hint: "Shares the frame with your video, so you stay in view while you explain.",
  },
];

/** Pictures and videos that cover parts of a clip while its sound goes on. */
export function BrollPanel({
  project,
  clip,
  time,
  tools,
  problems,
  settings,
  update,
  seek,
  notify,
}: {
  project: Project;
  clip?: Clip;
  time: number;
  tools: BrollTools;
  /** Why some videos cannot be heard, by the ids of their cutaways. */
  problems: ReadonlyMap<string, string>;
  settings: Settings;
  update: (changes: Partial<Project>) => boolean;
  seek: (time: number) => void;
  notify: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const all = project.broll ?? [];
  const items = clip ? cutawaysIn(all, clip) : [];
  function toggle(item: Broll) {
    if (tools.opened === item.id) return tools.open(undefined);
    tools.open(item.id);
    seek(momentOf(item, time, clip));
  }
  const change = (item: Broll, changes: Partial<Broll>) =>
    update({
      broll: sortCutaways(
        all.map((other) =>
          other.id === item.id ? { ...other, ...changes } : other,
        ),
      ),
    });
  return (
    <>
      <div className="control-heading">
        <h3>Show, don’t just tell.</h3>
        <p>
          Pictures and videos over parts of a clip, while its sound goes on.
        </p>
      </div>
      {!clip ? (
        <p className="hint">Select a clip to add pictures and videos to it.</p>
      ) : (
        <>
          <button
            className="button secondary full"
            disabled={tools.reading}
            onClick={() => input.current?.click()}
          >
            {tools.reading ? (
              <LoaderCircle size={15} className="spin" aria-hidden="true" />
            ) : (
              <ImagePlus size={15} aria-hidden="true" />
            )}{" "}
            {tools.reading ? "Adding…" : "Add pictures or videos"}
          </button>
          <PreparingFile
            preparation={tools.preparation}
            cancel={tools.stopReading}
          />
          <input
            ref={input}
            type="file"
            aria-label="Picture files"
            accept={FILES}
            multiple
            hidden
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              void tools.add(files);
            }}
          />
          <p className="hint">
            They start at the playhead. While you are here, you can also drop
            them anywhere in this window, or paste a screenshot.
          </p>
          {items.length > 0 && (
            <ul className={list.list} aria-label="B-roll in this clip">
              {items.map((item) => (
                <Cutaway
                  key={item.id}
                  project={project}
                  item={item}
                  clip={clip}
                  time={time}
                  tools={tools}
                  problem={problems.get(item.id)}
                  canDraw={!!settings.key.trim()}
                  onToggle={() => toggle(item)}
                  onChange={(changes) => change(item, changes)}
                  onRemove={() => tools.remove(item.id)}
                  notify={notify}
                />
              ))}
            </ul>
          )}
          <ModelPictures
            items={items.filter((item) => !item.own)}
            hasCaptions={project.cues.length > 0}
            tools={tools}
            settings={settings}
          />
        </>
      )}
    </>
  );
}

function Cutaway({
  project,
  item,
  clip,
  time,
  tools,
  problem,
  canDraw,
  onToggle,
  onChange,
  onRemove,
  notify,
}: {
  project: Project;
  item: Broll;
  clip: Clip;
  time: number;
  tools: BrollTools;
  /** Why nobody hears its own sound. */
  problem?: string;
  /** There is a key for the image model. */
  canDraw: boolean;
  onToggle: () => void;
  onChange: (changes: Partial<Broll>) => void;
  onRemove: () => void;
  notify: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const items = project.broll ?? [];
  const open = tools.opened === item.id;
  const missing = isMissing(item.id);
  const shown = cutawayOf(item);
  const axis = shown && cutawayAxis(project, shown);
  const seconds = secondsOnScreen(clip, item);
  const fit = item.fit ?? "cover";
  const { film } = item;
  const word = cutawayWord([item]);
  /** What a video has to show from where it begins. */
  const rest = film ? film.seconds - (film.from ?? 0) : 0;
  return (
    <li className={open ? list.open : ""}>
      <button className={list.item} aria-expanded={open} onClick={onToggle}>
        <Thumb id={item.id} version={tools.version} isFilm={!!film} />
        <span>
          <strong>{item.prompt || "Picture"}</strong>
          <small>
            {formatTime(item.start, true)} · {seconds.toFixed(1)}
            {film && film.seconds > seconds + 0.05
              ? ` of ${film.seconds.toFixed(1)} s`
              : " s"}
            {missing && <em> · no {word}</em>}
          </small>
        </span>
      </button>
      {open && (
        <ItemControls>
          <Choice<BrollFit>
            label={`How the ${word} is shown`}
            value={fit}
            options={FITS}
            onChange={(fit) => onChange({ fit })}
          />
          <p className="hint">
            {FITS.find(({ value }) => value === fit)!.hint}
          </p>
          {axis && (
            <Slider
              label="Visible part"
              value={item[axis] ?? 50}
              min={0}
              max={100}
              text={`${Math.round(item[axis] ?? 50)}%`}
              onChange={(at) => onChange({ [axis]: at })}
            />
          )}
          {film && <Beginning film={film} onChange={onChange} />}
          <Slider
            label="Stays for"
            value={Math.round(seconds * 10) / 10}
            min={SHORTEST_CUTAWAY}
            max={Math.max(
              Math.ceil(seconds * 10) / 10,
              Math.floor(
                longestStay(
                  clip,
                  items,
                  item.id,
                  Math.max(LONGEST_STAY, rest),
                ) * 10,
              ) / 10,
            )}
            step={0.1}
            text={`${seconds.toFixed(1)} s`}
            onChange={(stay) =>
              onChange({ end: endAfter(clip, item.start, stay) })
            }
          />
          {film && seconds > rest + 0.05 && (
            <p className="hint">
              It is over after {rest.toFixed(1)} s, and starts over then.
            </p>
          )}
          {film && (
            <Slider
              label="Its own sound"
              value={film.volume ?? 0}
              min={0}
              max={100}
              step={5}
              text={film.volume ? `${film.volume}%` : "Off"}
              onChange={(volume) =>
                onChange({ film: filmWith(film, { volume }) })
              }
            />
          )}
          {!!film?.volume && problem && !missing && (
            <p className="error-text">{problem}</p>
          )}
          {!!film?.volume && !problem && seconds > LONGEST_FILM_SOUND && (
            <p className="hint">
              It is heard for the first {LONGEST_FILM_SOUND / 60} minutes.
            </p>
          )}
          {!item.own && (
            <textarea
              aria-label={`Prompt for B-roll at ${formatTime(item.start)}`}
              defaultValue={item.prompt}
              maxLength={400}
              rows={3}
              onBlur={({ target }) => {
                const prompt = target.value.trim();
                if (prompt && prompt !== item.prompt) onChange({ prompt });
              }}
            />
          )}
          <div className={list.actions}>
            <button
              className="text-link"
              onClick={() => {
                const range = startAt(clip, items, item.id, time);
                if (range) onChange(range);
                else notify("Move the playhead to a free moment of this clip.");
              }}
            >
              Start at the playhead
            </button>
            {item.own ? (
              <button
                className="text-link"
                disabled={tools.reading}
                onClick={() => input.current?.click()}
              >
                {missing ? "Choose the file again" : `Use another ${word}`}
              </button>
            ) : (
              <button
                className="text-link"
                disabled={!!tools.drawing || !canDraw}
                onClick={() => void tools.generate([item])}
              >
                <RefreshCw size={12} aria-hidden="true" />{" "}
                {missing ? "Generate" : "Regenerate"}
              </button>
            )}
            <button className="text-link" onClick={onRemove}>
              <Trash2 size={12} aria-hidden="true" /> Remove
            </button>
          </div>
          {item.own && missing && (
            <p className="error-text">
              This {word} is not on this device. Until you choose it again,{" "}
              {film ? "your own video" : "the video"} is shown.
            </p>
          )}
          <input
            ref={input}
            type="file"
            aria-label="Another picture file"
            accept={FILES}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void tools.replace(item, file);
            }}
          />
        </ItemControls>
      )}
    </li>
  );
}

/** Chooses which part of a video is seen. It may start over before it ends. */
function Beginning({
  film,
  onChange,
}: {
  film: BrollFilm;
  onChange: (changes: Pick<Broll, "film">) => void;
}) {
  const from = film.from ?? 0;
  const latest =
    Math.floor(Math.max(from, film.seconds - SHORTEST_CUTAWAY) * 10) / 10;
  if (!latest) return null;
  return (
    <Slider
      label="Begins at"
      value={Math.round(from * 10) / 10}
      min={0}
      max={latest}
      step={0.1}
      text={formatTime(from, true)}
      onChange={(from) => onChange({ film: filmWith(film, { from }) })}
    />
  );
}

/** Pictures from an image model, which finds their moments as well. */
function ModelPictures({
  items,
  hasCaptions,
  tools,
  settings,
}: {
  items: Broll[];
  hasCaptions: boolean;
  tools: BrollTools;
  settings: Settings;
}) {
  const model = getImageModel(settings.imageModel);
  const hasKey = !!settings.key.trim();
  const busy = !!tools.drawing;
  const missing = items.filter(({ id }) => isMissing(id));
  return (
    <section className={styles.model} aria-label="AI B-roll">
      <h4>Let AI make pictures</h4>
      <p className="hint">
        An image model on OpenRouter finds moments in your transcript and makes
        a picture for each of them, billed to your account ({model.name}
        {model.quality ? `, ${settings.imageQuality} quality` : ""}).
        {!hasKey && " Add your OpenRouter key in AI settings to use it."}
      </p>
      {!hasCaptions && (
        <p className="error-text">
          Add captions first so the AI can read them.
        </p>
      )}
      <div className="button-row">
        <button
          className="button secondary compact"
          disabled={busy || !hasKey || !hasCaptions}
          onClick={() => void tools.plan()}
        >
          <Sparkles size={14} aria-hidden="true" />{" "}
          {items.length ? "Plan again" : "Plan with AI"}
        </button>
        {missing.length > 0 && (
          <button
            className="button secondary compact"
            disabled={busy || !hasKey}
            onClick={() => void tools.generate(missing)}
          >
            <ImagePlus size={14} aria-hidden="true" /> Generate {missing.length}{" "}
            missing
          </button>
        )}
      </div>
      {busy && (
        <div className="busy-note" role="status">
          <span>{tools.drawing}</span>
          <button className="text-link" onClick={tools.cancel}>
            <X size={12} aria-hidden="true" /> Cancel
          </button>
        </div>
      )}
      <p className="hint">
        All pictures and videos stay on this device and are not part of project
        backups.
      </p>
    </section>
  );
}

/** Drawn again whenever a picture has come or gone. */
export function Thumb({
  id,
  version,
  isFilm,
}: {
  id: string;
  version: number;
  isFilm: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const thumb = getBrollThumb(id);
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const { width, height } = context.canvas;
    context.clearRect(0, 0, width, height);
    if (!thumb || isMissing(id)) return;
    context.drawImage(thumb, 0, 0, width, height);
    if (isFilm) drawPlaySign(context, width);
  }, [id, version, isFilm]);
  return <canvas ref={canvas} width={96} height={96} aria-hidden="true" />;
}
/** Tells a video from a picture. */
function drawPlaySign(context: CanvasRenderingContext2D, size: number) {
  const middle = size / 2;
  const reach = size * 0.09;
  context.fillStyle = "rgb(0 0 0 / 60%)";
  context.beginPath();
  context.arc(middle, middle, size * 0.21, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#fff";
  context.beginPath();
  context.moveTo(middle - reach * 0.8, middle - reach * 1.2);
  context.lineTo(middle + reach * 1.3, middle);
  context.lineTo(middle - reach * 0.8, middle + reach * 1.2);
  context.fill();
}
