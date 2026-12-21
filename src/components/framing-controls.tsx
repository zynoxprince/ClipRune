"use client";
import type { ReactNode } from "react";
import { ArrowLeftRight } from "lucide-react";
import {
  type Project,
  type Aspect,
  type VisualSettings,
  ASPECTS,
} from "@/lib/types";
import { SPLIT_FOCUS } from "@/lib/framing";
import { formatTime } from "@/lib/transcript";
import { Slider } from "./controls";
import { FocusPoints } from "./focus-points";
export function FramingControls({
  project,
  update,
  time,
  playing,
  seek,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  time: number;
  playing: boolean;
  seek: (time: number) => void;
}) {
  const mode = project.frameMode ?? "fill";
  const zoom = project.cropZoom ?? 100;
  const needsCrop =
    zoom > 100 ||
    Math.abs(project.width / project.height - ASPECTS[project.aspect]) > 0.001;
  const cropAxis =
    project.width / project.height > ASPECTS[project.aspect]
      ? ("horizontal" as const)
      : ("vertical" as const);
  const sideBySide = ASPECTS[project.aspect] > 1;
  const zoomSlider = (
    <Slider
      label="Zoom"
      value={zoom}
      min={100}
      max={300}
      step={5}
      onChange={(cropZoom) => update({ cropZoom })}
    />
  );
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
      {project.demo ? (
        <p className="hint">
          The animated sample fills its frame. Import a video to use crop focus
          and fit layouts.
        </p>
      ) : (
        <>
          <span className="field-label">Framing</span>
          <div className="segmented wide">
            <button
              className={mode === "fill" ? "active" : ""}
              aria-pressed={mode === "fill"}
              onClick={() => update({ frameMode: "fill" })}
            >
              Fill frame
            </button>
            <button
              className={mode === "fit" ? "active" : ""}
              aria-pressed={mode === "fit"}
              onClick={() => update({ frameMode: "fit" })}
            >
              Fit whole video
            </button>
            <button
              className={mode === "split" ? "active" : ""}
              aria-pressed={mode === "split"}
              onClick={() => update({ frameMode: "split" })}
            >
              Split screen
            </button>
          </div>
          {mode === "fill" ? (
            <>
              {zoomSlider}
              <FocusPoints
                project={project}
                update={update}
                time={time}
                playing={playing}
                seek={seek}
                axes={zoom > 100 ? ["horizontal", "vertical"] : [cropAxis]}
                needsCrop={needsCrop}
              />
            </>
          ) : mode === "split" ? (
            <SplitControls
              project={project}
              update={update}
              sideBySide={sideBySide}
            >
              {zoomSlider}
            </SplitControls>
          ) : (
            <>
              <label className="field-label" htmlFor="frame-background">
                Background
              </label>
              <select
                id="frame-background"
                value={project.frameBackground ?? "solid"}
                onChange={(e) =>
                  update({
                    frameBackground: e.target.value as "solid" | "blur",
                  })
                }
              >
                <option value="solid">Solid color</option>
                <option value="blur">Blurred source video</option>
              </select>
              {project.frameBackground !== "blur" && (
                <div className="background-color">
                  <label htmlFor="background-color">Background color</label>
                  <input
                    id="background-color"
                    type="color"
                    value={project.backgroundColor ?? "#111817"}
                    onChange={(e) =>
                      update({ backgroundColor: e.target.value })
                    }
                  />
                </div>
              )}
              <p className="hint">
                Keep every edge of the source visible. Captions are placed over
                the finished frame.
              </p>
            </>
          )}
        </>
      )}
      <div className="source-info">
        <h4>Source video</h4>
        <span>
          {project.width} × {project.height}
        </span>
        <span>{formatTime(project.duration)} duration</span>
        <span>{project.fileName}</span>
      </div>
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
