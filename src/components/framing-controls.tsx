"use client";
import type { ReactNode } from "react";
import { ArrowLeftRight } from "lucide-react";
import { PLAIN_ARTWORK } from "@/lib/artwork";
import {
  type Project,
  type Aspect,
  type CardShape,
  type VisualSettings,
  ASPECTS,
} from "@/lib/types";
import { SPLIT_FOCUS } from "@/lib/framing";
import {
  CARD_SHAPE,
  cardPosition,
  cardSize,
  frameBackground,
  showsAll,
} from "@/lib/picture-area";
import { readArtwork } from "@/lib/picture-file";
import { moveCard } from "@/lib/reframe";
import { formatTime } from "@/lib/transcript";
import { Choice, Slider } from "./controls";
import { FocusPoints } from "./focus-points";
import { PictureField } from "./picture-field";
import { PlaceByItself } from "./place-by-itself";
import styles from "./framing-controls.module.css";

type Artwork = Pick<Project, "artwork" | "width" | "height">;

export function FramingControls({
  project,
  update,
  onArtwork,
  focus,
  time,
  playing,
  seek,
  children,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  /** Cover art belongs to a recording, and so to all of its clips. */
  onArtwork: (changes: Artwork) => void;
  /** Where the crop is aimed, which can belong to one clip on its own. */
  focus: {
    project: Project;
    update: (changes: Partial<VisualSettings>) => void;
    note?: string;
  };
  time: number;
  playing: boolean;
  seek: (time: number) => void;
  /** Other ways to aim the crop, to try before doing it by hand. */
  children: ReactNode;
}) {
  const mode = project.frameMode ?? "fill";
  const recording = !!project.audioOnly;
  const zoomSlider = (
    <Slider
      label="Zoom"
      value={project.cropZoom ?? 100}
      min={100}
      max={300}
      step={5}
      onChange={(cropZoom) => update({ cropZoom })}
    />
  );
  const focusPoints = (
    <FocusPoints {...focus} time={time} playing={playing} seek={seek} />
  );
  const cropped = !showsAll(project) || (project.cropZoom ?? 100) > 100;
  return (
    <>
      <div className="control-heading">
        <h3>A frame for every feed.</h3>
        <p>Make your video feel at home.</p>
      </div>
      <span className="field-label">Aspect ratio</span>
      <div className="aspect-grid">
        {(["9:16", "1:1", "16:9", "4:5"] as Aspect[]).map((aspect) => (
          <button
            key={aspect}
            className={project.aspect === aspect ? "selected" : ""}
            aria-pressed={project.aspect === aspect}
            onClick={() => update({ aspect })}
          >
            <span
              className="aspect-symbol"
              style={{ aspectRatio: aspect.replace(":", "/") }}
            />
            {aspect}
            <small>
              {aspect === "9:16"
                ? "Reels / Shorts"
                : aspect === "1:1"
                  ? "Square"
                  : aspect === "16:9"
                    ? "YouTube"
                    : "Portrait"}
            </small>
          </button>
        ))}
      </div>
      {recording && <ArtworkControls {...{ project, onArtwork }} />}
      {project.demo ? (
        <p className="hint">
          The animated sample fills its frame. Import a video to use crop focus
          and other layouts.
        </p>
      ) : (
        <>
          <span className="field-label">Framing</span>
          <LayoutPicker
            mode={mode}
            recording={recording}
            onChange={(frameMode) => update({ frameMode })}
          />
          {mode === "fill" ? (
            <>
              {zoomSlider}
              {!recording && (
                <>
                  {children}
                  <div className="divider" />
                </>
              )}
              {focusPoints}
            </>
          ) : mode === "split" ? (
            <SplitControls
              project={project}
              update={update}
              sideBySide={ASPECTS[project.aspect] > 1}
            >
              {zoomSlider}
            </SplitControls>
          ) : mode === "card" ? (
            <>
              <CardControls project={project} update={update} />
              <div className="divider" />
              {zoomSlider}
              {!recording && children}
              {cropped && focusPoints}
            </>
          ) : (
            <>
              <Background project={project} update={update} />
              <p className="hint">
                Keep every edge of the source visible. Captions are placed over
                the finished frame.
              </p>
            </>
          )}
        </>
      )}
      {(project.demo || (!recording && (mode === "fit" || mode === "split"))) &&
        children}
      <div className="source-info">
        <h4>Source {recording ? "recording" : "video"}</h4>
        {!recording && (
          <span>
            {project.width} × {project.height}
          </span>
        )}
        <span>{formatTime(project.duration)} duration</span>
        <span>{project.fileName}</span>
      </div>
    </>
  );
}

type FrameMode = NonNullable<VisualSettings["frameMode"]>;
function LayoutPicker({
  mode,
  recording,
  onChange,
}: {
  mode: FrameMode;
  recording: boolean;
  onChange: (mode: FrameMode) => void;
}) {
  const layouts: { value: FrameMode; label: string }[] = [
    { value: "fill", label: "Fill frame" },
    {
      value: "fit",
      label: recording ? "Fit whole picture" : "Fit whole video",
    },
    { value: "card", label: "Card" },
  ];
  // Two views of one picture that never changes would show nothing new.
  if (!recording) layouts.push({ value: "split", label: "Split screen" });
  return (
    <div className={styles.layouts} role="group" aria-label="Framing">
      {layouts.map(({ value, label }) => (
        <button
          key={value}
          aria-pressed={mode === value}
          onClick={() => onChange(value)}
        >
          <i className={styles[value]} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

const CARD_SHAPES: { value: CardShape; label: string }[] = [
  { value: "source", label: "Original" },
  { value: "1:1", label: "1:1" },
  { value: "4:5", label: "4:5" },
  { value: "9:16", label: "9:16" },
  { value: "16:9", label: "16:9" },
];
function CardControls({
  project,
  update,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  return (
    <>
      <p className="hint">
        The picture on a calm background, with room for a title, captions and a
        sound wave. Drag it up or down to move it.
      </p>
      <span className="field-label">Shape of the card</span>
      <Choice<CardShape>
        label="Shape of the card"
        value={project.cardShape ?? CARD_SHAPE}
        options={CARD_SHAPES}
        onChange={(cardShape) => update({ cardShape })}
      />
      <Slider
        label="Card size"
        value={cardSize(project)}
        min={50}
        max={160}
        onChange={(cardSize) => update({ cardSize })}
      />
      <Slider
        label="Card position"
        value={cardPosition(project)}
        min={10}
        max={90}
        onChange={(place) => update(moveCard(project, place))}
      />
      <PlaceByItself
        places={[project.cardPosition, project.cardSize]}
        onChoose={() => update({ cardPosition: "auto", cardSize: "auto" })}
      />
      <Background project={project} update={update} />
    </>
  );
}

/** What is around a picture that does not fill the frame. */
function Background({
  project,
  update,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const background = frameBackground(project);
  return (
    <>
      <label className="field-label" htmlFor="frame-background">
        Background
      </label>
      <select
        id="frame-background"
        value={background}
        onChange={(e) =>
          update({ frameBackground: e.target.value as "solid" | "blur" })
        }
      >
        <option value="solid">Solid color</option>
        <option value="blur">
          Blurred {project.audioOnly ? "cover art" : "source video"}
        </option>
      </select>
      {background === "solid" && (
        <div className="background-color">
          <label htmlFor="background-color">Background color</label>
          <input
            id="background-color"
            type="color"
            value={project.backgroundColor ?? "#111817"}
            onChange={(e) => update({ backgroundColor: e.target.value })}
          />
        </div>
      )}
    </>
  );
}

/** What a recording without video shows. */
function ArtworkControls({
  project,
  onArtwork,
}: {
  project: Project;
  onArtwork: (changes: Artwork) => void;
}) {
  return (
    <>
      <span className="field-label">Cover art</span>
      <PictureField
        picture={project.artwork}
        alt="Cover art"
        fills
        fileLabel="Cover art file"
        choose={project.artwork ? "Use another picture" : "Choose a picture"}
        failure="This picture could not be read."
        onChoose={async (file) => onArtwork(await readArtwork(file))}
        onRemove={() => onArtwork({ artwork: undefined, ...PLAIN_ARTWORK })}
      />
      {!project.artwork && (
        <p className="hint">
          Without a picture, the cover shows the name of this project in your
          accent color.
        </p>
      )}
    </>
  );
}

/** Two views of the same video, each with its own focus. */
function SplitControls({
  project,
  update,
  sideBySide,
  children,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  sideBySide: boolean;
  children: ReactNode;
}) {
  const names = sideBySide ? ["Left", "Right"] : ["Top", "Bottom"];
  const swap = () =>
    update({
      splitX: project.splitX2 ?? SPLIT_FOCUS.x2,
      splitY: project.splitY2 ?? SPLIT_FOCUS.y2,
      splitX2: project.splitX ?? SPLIT_FOCUS.x,
      splitY2: project.splitY ?? SPLIT_FOCUS.y,
    });
  return (
    <>
      <p className="hint">
        Show two people, or a face and the screen, from one recording. Drag each
        half of the picture to aim it at its subject.
      </p>
      <Slider
        label={`${names[0]} left–right`}
        value={project.splitX ?? SPLIT_FOCUS.x}
        min={0}
        max={100}
        onChange={(splitX) => update({ splitX })}
      />
      <Slider
        label={`${names[0]} up–down`}
        value={project.splitY ?? SPLIT_FOCUS.y}
        min={0}
        max={100}
        onChange={(splitY) => update({ splitY })}
      />
      <Slider
        label={`${names[1]} left–right`}
        value={project.splitX2 ?? SPLIT_FOCUS.x2}
        min={0}
        max={100}
        onChange={(splitX2) => update({ splitX2 })}
      />
      <Slider
        label={`${names[1]} up–down`}
        value={project.splitY2 ?? SPLIT_FOCUS.y2}
        min={0}
        max={100}
        onChange={(splitY2) => update({ splitY2 })}
      />
      {children}
      <button className="text-link" onClick={swap}>
        <ArrowLeftRight size={12} /> Swap the two views
      </button>
    </>
  );
}
