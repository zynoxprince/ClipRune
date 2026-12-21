"use client";
import { Fragment, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  cropFocusAtTime,
  MAX_CROP_KEYFRAMES,
  upsertCropKeyframe,
} from "@/lib/crop-motion";
import { formatTime } from "@/lib/transcript";
import type { Project, VisualSettings } from "@/lib/types";
import styles from "./focus-points.module.css";

function pointTime(time: number) {
  const milliseconds = Math.round(time * 1000);
  return `${formatTime(Math.floor(milliseconds / 1000))}.${String(milliseconds % 1000).padStart(3, "0")}`;
}

export function FocusPoints({
  project,
  time,
  playing,
  needsCrop,
  axes,
  seek,
  update,
}: {
  project: Project;
  time: number;
  playing: boolean;
  needsCrop: boolean;
  /** Directions the crop can move; zooming in frees the second one. */
  axes: readonly ("horizontal" | "vertical")[];
  seek: (time: number) => void;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const [error, setError] = useState("");
  const points = project.cropKeyframes ?? [];
  // Restored projects can have finer timing than the UI's new-point precision.
  // A jump to an existing point must edit that exact source time, even at cap.
  const sourceTime =
    points.find((point) => point.time === time)?.time ??
    Math.min(project.duration, Math.max(0, Math.round(time * 1000) / 1000));
  const focus = cropFocusAtTime(project, sourceTime);
  const existingPoint = points.some((point) => point.time === sourceTime);
  const atLimit = points.length >= MAX_CROP_KEYFRAMES && !existingPoint;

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

  function clear() {
    setError("");
    update({ cropX: focus.x, cropY: focus.y, cropKeyframes: [] });
  }

  return (
    <section aria-label="Crop focus">
      {axes.map((axis) => {
        const position = axis === "horizontal" ? focus.x : focus.y;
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
              disabled={
                !needsCrop || (points.length > 0 && (playing || atLimit))
              }
              type="range"
              min={0}
              max={100}
              value={position}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (points.length) {
                  savePoint(
                    axis === "horizontal"
                      ? { ...focus, x: value }
                      : { ...focus, y: value },
                  );
                } else {
                  setError("");
                  update(
                    axis === "horizontal"
                      ? { cropX: value, cropKeyframes: [] }
                      : { cropY: value, cropKeyframes: [] },
                  );
                }
              }}
            />
          </Fragment>
        );
      })}
      <p className="hint">
        {!needsCrop
          ? "Your source already matches this aspect ratio. Zoom in to reframe it."
          : points.length
            ? "Changing focus adds or updates a point at the paused playhead. The crop moves smoothly between your points."
            : "Move the crop to keep your subject in frame. Add focus points to move it over time."}
      </p>
      <div className={styles.heading}>
        <h4>Focus movement</h4>
        <span>
          {points.length} / {MAX_CROP_KEYFRAMES}
        </span>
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
      {playing && <p className="hint">Pause playback to edit focus points.</p>}
      {atLimit && (
        <p className="hint">
          Choose an existing point or remove one before adding another.
        </p>
      )}
      {points.length > 0 ? (
        <>
          <ol className={styles.points} aria-label="Focus points">
            {points.map((point) => (
              <li key={point.time}>
                <button
                  className={styles.point}
                  aria-label={`Jump to focus point at ${pointTime(point.time)}`}
                  aria-current={
                    Math.abs(point.time - sourceTime) < 0.0005
                      ? "true"
                      : undefined
                  }
                  onClick={() => seek(point.time)}
                >
                  <span>{pointTime(point.time)}</span>
                  <small>
                    X {Math.round(point.x)}% · Y {Math.round(point.y)}%
                  </small>
                </button>
                <button
                  className={styles.remove}
                  disabled={playing}
                  aria-label={`Remove focus point at ${pointTime(point.time)}`}
                  onClick={() => {
                    setError("");
                    if (points.length === 1) clear();
                    else
                      update({
                        cropKeyframes: points.filter(
                          (entry) => entry.time !== point.time,
                        ),
                      });
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ol>
          <button className="text-link" disabled={playing} onClick={clear}>
            Clear focus points
          </button>
        </>
      ) : (
        <p className="hint">
          Set points manually at different moments. The first and last positions
          hold outside their times.
        </p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
