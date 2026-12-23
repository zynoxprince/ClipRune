"use client";
import { Fragment, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  cropFocusAtTime,
  focusPointTime,
  focusSteps,
  MAX_CROP_KEYFRAMES,
  upsertCropKeyframe,
  type FocusStep,
} from "@/lib/crop-motion";
import { formatTime } from "@/lib/transcript";
import { croppedPictures, showsAll } from "@/lib/picture-area";
import { moveWithin, pictureAt, within, type Pictures } from "@/lib/pictures";
import { stopFollowing, waysToMove } from "@/lib/reframe";
import type { CropKeyframe, Project, VisualSettings } from "@/lib/types";
import { PictureChoice } from "./picture-choice";
import styles from "./focus-points.module.css";

function pointTime(time: number) {
  const milliseconds = Math.round(time * 1000);
  return `${formatTime(Math.floor(milliseconds / 1000))}.${String(milliseconds % 1000).padStart(3, "0")}`;
}

export function FocusPoints({
  project,
  note,
  time,
  playing,
  seek,
  update,
}: {
  project: Project;
  /** What these points belong to, where that is not obvious. */
  note?: string;
  time: number;
  playing: boolean;
  seek: (time: number) => void;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const [error, setError] = useState("");
  const zoomed = (project.cropZoom ?? 100) > 100;
  const needsCrop = zoomed || !showsAll(project);
  const points = project.cropKeyframes ?? [];
  const sourceTime = focusPointTime(points, time, project.duration);
  const focus = cropFocusAtTime(project, sourceTime);
  const pictures = croppedPictures(project);
  const hasTwo = pictures.cameraAt !== undefined;
  /**
   * Directions the usual crop can move; zooming in frees the second one. A
   * closer look at this moment has its own.
   */
  const ways = waysToMove(
    { ...project, cropScenes: undefined },
    { time: sourceTime },
  );
  const axes = zoomed
    ? (["horizontal", "vertical"] as const)
    : ([ways.x ? "horizontal" : "vertical"] as const);
  const existingPoint = points.some((point) => point.time === sourceTime);
  const atLimit = points.length >= MAX_CROP_KEYFRAMES && !existingPoint;
  const disabled = !needsCrop || (points.length > 0 && (playing || atLimit));

  function savePoint(next = focus) {
    if (playing || !needsCrop) return;
    try {
      const cropKeyframes = upsertCropKeyframe(
        points,
        { time: sourceTime, ...next },
        project.duration,
      );
      setError("");
      update({ cropKeyframes });
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not add this focus point.",
      );
    }
  }

  /** Aims the crop somewhere else: from now on, or in all of the clip. */
  function aim(next: Partial<typeof focus>) {
    if (points.length) return savePoint({ ...focus, ...next });
    setError("");
    update({
      ...(next.x !== undefined && { cropX: next.x }),
      ...(next.y !== undefined && { cropY: next.y }),
      cropKeyframes: [],
    });
  }

  function clear() {
    setError("");
    update(stopFollowing(project, sourceTime));
  }

  return (
    <section aria-label="Crop focus">
      {hasTwo && (
        <PictureChoice
          label="What fills the picture"
          x={focus.x}
          onChange={(focus) => !disabled && aim(focus)}
        />
      )}
      {axes.map((axis) => {
        const position =
          axis === "horizontal" ? within(pictures, focus.x) : focus.y;
        return (
          <Fragment key={axis}>
            <div className="range-heading">
              <label htmlFor={`crop-${axis}`}>
                {axis === "horizontal" ? "Horizontal focus" : "Vertical focus"}
              </label>
              <span>{Math.round(position * 10) / 10}%</span>
            </div>
            <input
              id={`crop-${axis}`}
              disabled={disabled}
              type="range"
              min={0}
              max={100}
              value={position}
              onChange={(event) => {
                const value = Number(event.target.value);
                aim(
                  axis === "horizontal"
                    ? { x: moveWithin(pictures, focus.x, () => value) }
                    : { y: value },
                );
              }}
            />
          </Fragment>
        );
      })}
      <p className="hint">{hintFor(project, needsCrop)}</p>
      {note && needsCrop && <p className="hint">{note}</p>}
      {!project.audioOnly && (
        <>
          <div className={styles.heading}>
            <h4>Focus movement</h4>
            {points.length > 0 && (
              <span>
                {points.length} {points.length === 1 ? "point" : "points"}
              </span>
            )}
          </div>
          <div className={styles.actions}>
            <button
              className="button secondary"
              disabled={!needsCrop || playing || atLimit || existingPoint}
              onClick={() => savePoint()}
            >
              <Plus size={14} /> Add focus point
            </button>
            <span>Source {pointTime(sourceTime)}</span>
          </div>
          {playing && (
            <p className="hint">Pause playback to edit focus points.</p>
          )}
          {atLimit && (
            <p className="hint">
              {MAX_CROP_KEYFRAMES.toLocaleString("en-US")} points are the most
              there can be. Choose one of them, or remove one before adding
              another.
            </p>
          )}
          {points.length > 0 ? (
            <>
              <FocusList
                points={points}
                pictures={pictures}
                time={sourceTime}
                playing={playing}
                seek={seek}
                onRemove={(removed) => {
                  setError("");
                  const cropKeyframes = points.filter(
                    (point) => !removed.includes(point),
                  );
                  if (cropKeyframes.length) update({ cropKeyframes });
                  else clear();
                }}
              />
              <button className="text-link" disabled={playing} onClick={clear}>
                Clear focus points
              </button>
            </>
          ) : (
            <p className="hint">
              Set points manually at different moments. The first and last
              positions hold outside their times.
            </p>
          )}
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/** What the sliders do right now. */
function hintFor(
  { audioOnly, cropKeyframes, frameMode }: Project,
  needsCrop: boolean,
) {
  if (!needsCrop)
    return audioOnly
      ? "Your cover art already matches this aspect ratio. Zoom in to reframe it."
      : "Your source already matches this aspect ratio. Zoom in to reframe it.";
  if (cropKeyframes?.length)
    return "Changing focus here adds or updates a point at the paused playhead. Dragging the picture does too, or moves the whole stretch where the crop stands still.";
  const drag =
    frameMode === "card"
      ? "Drag the picture sideways, or a slider"
      : "Drag the picture itself, or this slider";
  return audioOnly
    ? `${drag}, to choose which part of your cover art is in view.`
    : `${drag}, to keep your subject in frame. Add focus points to move the crop over time.`;
}

/** Following people for minutes takes hundreds of points. */
const MOST_ROWS = 100;
/** Right after a jump, where its new place can be seen. */
const AFTER_JUMP = 0.001;

function FocusList({
  points,
  pictures,
  time,
  playing,
  seek,
  onRemove,
}: {
  points: readonly CropKeyframe[];
  pictures: Pictures;
  time: number;
  playing: boolean;
  seek: (time: number) => void;
  onRemove: (points: readonly CropKeyframe[]) => void;
}) {
  const steps = useMemo(() => focusSteps(points), [points]);
  const ahead = steps.findIndex(({ to }) => to.time >= time);
  const near = (ahead < 0 ? steps.length : ahead) - MOST_ROWS / 2;
  const first = Math.max(0, Math.min(steps.length - MOST_ROWS, near));
  const shown = (axis: "x" | "y", point: CropKeyframe) =>
    Math.round(axis === "x" ? within(pictures, point.x) : point.y);
  const change = (axis: "x" | "y", { from, to }: FocusStep) =>
    from && shown(axis, from) !== shown(axis, to)
      ? `${shown(axis, from)}% → ${shown(axis, to)}%`
      : `${shown(axis, to)}%`;
  return (
    <>
      <ol className={styles.points} aria-label="Focus points" start={first + 1}>
        {steps.slice(first, first + MOST_ROWS).map((step) => {
          const { from, to } = step;
          const target = from ? to.time + AFTER_JUMP : to.time;
          return (
            <li key={to.time}>
              <button
                className={styles.point}
                aria-label={`Jump to focus point at ${pointTime(to.time)}`}
                aria-current={
                  Math.abs(target - time) < 0.0005 ? "true" : undefined
                }
                onClick={() => seek(target)}
              >
                <span>{pointTime(to.time)}</span>
                <small>
                  {pictures.cameraAt !== undefined &&
                    (pictureAt(to.x) === "camera" ? "Camera · " : "Screen · ")}
                  X {change("x", step)} · Y {change("y", step)}
                </small>
              </button>
              <button
                className={styles.remove}
                disabled={playing}
                aria-label={`Remove focus point at ${pointTime(to.time)}`}
                onClick={() => onRemove(from ? [from, to] : [to])}
              >
                <Trash2 size={14} />
              </button>
            </li>
          );
        })}
      </ol>
      {steps.length > MOST_ROWS && (
        <p className="hint">
          Showing {MOST_ROWS} of {steps.length} changes, the ones around the
          playhead.
        </p>
      )}
    </>
  );
}
