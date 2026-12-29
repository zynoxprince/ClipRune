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
import { croppedPictures } from "@/lib/picture-area";
import { moveWithin, pictureAt, within, type Pictures } from "@/lib/pictures";
import { stopFollowing, waysToMove } from "@/lib/reframe";
import type { CropKeyframe, Project, VisualSettings } from "@/lib/types";
import { PictureChoice } from "./picture-choice";
import { Section } from "./section";
import styles from "./focus-points.module.css";

function pointTime(time: number) {
  const milliseconds = Math.round(time * 1000);
  return `${formatTime(Math.floor(milliseconds / 1000))}.${String(milliseconds % 1000).padStart(3, "0")}`;
}

/** What the crop belongs to, and the moment that it is aimed at. */
type Aiming = {
  project: Project;
  time: number;
  playing: boolean;
  update: (changes: Partial<VisualSettings>) => void;
};

/** Where the crop is aimed right now, and ways to aim it somewhere else. */
function useAim({ project, time, playing, update }: Aiming) {
  const [error, setError] = useState("");
  const points = project.cropKeyframes ?? [];
  const sourceTime = focusPointTime(points, time, project.duration);
  const focus = cropFocusAtTime(project, sourceTime);
  const isPoint = points.some((point) => point.time === sourceTime);
  const isFull = points.length >= MAX_CROP_KEYFRAMES && !isPoint;

  function savePoint(next = focus) {
    if (playing) return;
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
  /** From now on, or in all of the clip. */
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
  function remove(removed: readonly CropKeyframe[]) {
    setError("");
    const cropKeyframes = points.filter((point) => !removed.includes(point));
    if (cropKeyframes.length) update({ cropKeyframes });
    else clear();
  }
  return {
    ...{ points, sourceTime, focus, isPoint, isFull, error },
    ...{ savePoint, aim, clear, remove },
    disabled: points.length > 0 && (playing || isFull),
  };
}

/** What fills the frame, in a recording of a screen and a camera. */
export function FilledWith(aiming: Aiming) {
  const { focus, disabled, aim } = useAim(aiming);
  if (croppedPictures(aiming.project).cameraAt === undefined) return null;
  return (
    <PictureChoice
      label="What fills the picture"
      x={focus.x}
      onChange={(focus) => !disabled && aim(focus)}
    />
  );
}

/**
 * Sliders for those who don't drag the picture, and the points between which
 * the crop moves.
 */
export function FocusPoints({
  note,
  seek,
  ...aiming
}: Aiming & {
  /** What these points belong to, where that is not obvious. */
  note?: string;
  seek: (time: number) => void;
}) {
  const { project, playing } = aiming;
  const { points, sourceTime, focus, isPoint, isFull, ...tools } =
    useAim(aiming);
  const pictures = croppedPictures(project);
  /**
   * Directions the usual crop can move; zooming in frees the second one. A
   * closer look at this moment has its own.
   */
  const ways = waysToMove(
    { ...project, cropScenes: undefined },
    { time: sourceTime },
  );
  const zoomed = (project.cropZoom ?? 100) > 100;
  const axes = zoomed
    ? (["horizontal", "vertical"] as const)
    : ([ways.x ? "horizontal" : "vertical"] as const);
  const count = `${points.length} ${points.length === 1 ? "point" : "points"}`;
  return (
    <Section
      id="frame.aim"
      title="Aim it by hand"
      state={points.length ? count : undefined}
      problem={isFull ? "No room for more points" : undefined}
    >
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
              disabled={tools.disabled}
              type="range"
              min={0}
              max={100}
              value={position}
              onChange={(event) => {
                const value = Number(event.target.value);
                tools.aim(
                  axis === "horizontal"
                    ? { x: moveWithin(pictures, focus.x, () => value) }
                    : { y: value },
                );
              }}
            />
          </Fragment>
        );
      })}
      {note && <p className="hint">{note}</p>}
      {!project.audioOnly && (
        <>
          <p className="hint">
            {isFull
              ? `${MAX_CROP_KEYFRAMES.toLocaleString("en-US")} points are the most there can be. Choose one of them, or remove one before adding another.`
              : playing
                ? "Pause playback to edit focus points."
                : points.length
                  ? "The crop moves from point to point. Aiming it adds one at the playhead, or changes the one that is there."
                  : "Focus points move the crop over time. Add one, go on to another moment, and aim it again."}
          </p>
          <div className={styles.actions}>
            <button
              className="button secondary"
              disabled={playing || isFull || isPoint}
              onClick={() => tools.savePoint()}
            >
              <Plus size={14} /> Add focus point
            </button>
            <span>Source {pointTime(sourceTime)}</span>
          </div>
          {points.length > 0 && (
            <>
              <FocusList
                points={points}
                pictures={pictures}
                time={sourceTime}
                playing={playing}
                seek={seek}
                onRemove={tools.remove}
              />
              <button
                className="text-link"
                disabled={playing}
                onClick={tools.clear}
              >
                Clear focus points
              </button>
            </>
          )}
        </>
      )}
      {tools.error && (
        <p className="error-text" role="alert">
          {tools.error}
        </p>
      )}
    </Section>
  );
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
