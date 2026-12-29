"use client";
import type { ReactNode } from "react";
import { PLAIN_ARTWORK } from "@/lib/artwork";
import type {
  Aspect,
  CardShape,
  Clip,
  Project,
  VisualSettings,
} from "@/lib/types";
import {
  CARD_SHAPE,
  cardPosition,
  cardSize,
  frameBackground,
  hasCrop,
} from "@/lib/picture-area";
import { describeSearch } from "@/lib/follow-faces";
import { readArtwork } from "@/lib/picture-file";
import { moveCard } from "@/lib/reframe";
import { formatTime } from "@/lib/transcript";
import { Choice, Slider } from "./controls";
import { FilledWith, FocusPoints } from "./focus-points";
import { PictureField } from "./picture-field";
import { PlaceByItself } from "./place-by-itself";
import {
  ownViewAt,
  SceneControls,
  SceneSettings,
  viewChanges,
} from "./scene-controls";
import { Section } from "./section";
import { SplitControls } from "./split-controls";
import { SplitRoomControls } from "./split-room";
import type { SceneTools } from "./use-scenes";
import type { DirectorControls } from "./view-director";
import styles from "./framing-controls.module.css";

type Artwork = Pick<Project, "artwork" | "width" | "height">;

const SHAPES: { value: Aspect; label: string }[] = [
  { value: "9:16", label: "Shorts" },
  { value: "4:5", label: "Portrait" },
  { value: "1:1", label: "Square" },
  { value: "16:9", label: "YouTube" },
];

export function FramingControls({
  project,
  update,
  onArtwork,
  focus,
  onSwapViews,
  scenes,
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
  /** For the two views of a split screen. */
  onSwapViews: () => void;
  /** What is seen when. Absent without a clip, or for the sample. */
  scenes?: {
    /** With the clip's own settings applied. */
    project: Project;
    clip: Clip;
    tools: SceneTools;
    director: DirectorControls;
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
  const { note, ...aim } = { ...focus, time, playing };
  const cropped = hasCrop(focus.project);
  const zoomAndFaces = (
    <>
      {zoomSlider}
      <FilledWith {...aim} />
      {cropped ? (
        <p className="hint">
          Drag the picture {mode === "card" ? "sideways" : "in the preview"} to
          choose what is seen.
        </p>
      ) : (
        <p className="hint">
          All of your {recording ? "cover art" : "video"} is seen. Zoom in to
          choose a part of it.
        </p>
      )}
      {!recording && children}
    </>
  );
  const background = <Background project={project} update={update} />;
  const room = <SplitRoomControls project={project} update={update} />;
  const own = scenes && ownViewAt(scenes.project, time);
  /** What is seen as long as nothing else was chosen for some time. */
  const usual = {
    fill: zoomAndFaces,
    fit: (
      <>
        {background}
        {!recording && children}
      </>
    ),
    card: zoomAndFaces,
    split: (
      <>
        {room}
        <SplitControls
          {...focus}
          time={time}
          onSwap={onSwapViews}
          zoom={zoomSlider}
        >
          {children}
        </SplitControls>
      </>
    ),
  }[mode];
  const changes = scenes ? viewChanges(scenes.project, scenes.clip) : 0;
  return (
    <>
      <span className={`field-label ${styles.first}`}>Shape</span>
      <div className="aspect-grid" role="group" aria-label="Shape">
        {SHAPES.map(({ value, label }) => (
          <button
            key={value}
            className={project.aspect === value ? "selected" : ""}
            aria-pressed={project.aspect === value}
            onClick={() => update({ aspect: value })}
          >
            <span
              className="aspect-symbol"
              style={{ aspectRatio: value.replace(":", "/") }}
            />
            {value}
            <small>{label}</small>
          </button>
        ))}
      </div>
      {recording && <ArtworkControls {...{ project, onArtwork }} />}
      {project.demo ? (
        <>
          <p className="hint">
            The animated sample fills its frame. Import a video to use crop
            focus and other layouts.
          </p>
          {children}
        </>
      ) : (
        <>
          <span className="field-label">Framing</span>
          <LayoutPicker
            mode={mode}
            recording={recording}
            onChange={(frameMode) => update({ frameMode })}
          />
          {mode === "card" && (
            <Section id="frame.card" title="Shape, size and place">
              <CardControls project={project} update={update} />
            </Section>
          )}
          <Section
            id="frame.focus"
            title={own ? "From here on" : usualName(mode, recording)}
          >
            {own ? (
              <SceneSettings
                {...scenes}
                scene={own}
                time={time}
                update={focus.update}
                background={background}
                follow={!recording && children}
                room={room}
              />
            ) : (
              usual
            )}
          </Section>
          {!own && cropped && <FocusPoints {...{ ...aim, note, seek }} />}
          {scenes && (
            <Section
              id="frame.scenes"
              title={mode === "split" ? "Views over time" : "Closer looks"}
              state={
                changes === 1
                  ? "One change"
                  : changes
                    ? `${changes} changes`
                    : "None"
              }
              changed={changes > 0}
              progress={
                scenes.director.search?.views
                  ? describeSearch(scenes.director.search)
                  : undefined
              }
            >
              <SceneControls {...scenes} time={time} updateStyle={update} />
            </Section>
          )}
        </>
      )}
      <Section
        id="frame.source"
        title={`Source ${recording ? "recording" : "video"}`}
      >
        <div className="source-info">
          {!recording && (
            <span>
              {project.width} × {project.height}
            </span>
          )}
          <span>{formatTime(project.duration)} duration</span>
          <span>{project.fileName}</span>
        </div>
      </Section>
    </>
  );
}

/** What a layout has to set, as long as nothing else is seen. */
function usualName(mode: FrameMode, recording: boolean) {
  if (mode === "fit") return "Around the picture";
  if (mode === "split") return "Both views";
  return recording ? "Zoom" : "Zoom and faces";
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
