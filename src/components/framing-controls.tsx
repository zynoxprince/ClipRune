"use client";
import {
  type Project,
  type Aspect,
  type VisualSettings,
  ASPECTS,
} from "@/lib/types";
import { formatTime } from "@/lib/transcript";
export function FramingControls({
  project,
  update,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const mode = project.frameMode ?? "fill";
  const needsCrop =
    Math.abs(project.width / project.height - ASPECTS[project.aspect]) > 0.001;
  const cropAxis =
    project.width / project.height > ASPECTS[project.aspect]
      ? "horizontal"
      : "vertical";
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
          </div>
          {mode === "fill" ? (
            <>
              <div className="range-heading">
                <label htmlFor="crop-position">
                  {cropAxis === "horizontal"
                    ? "Horizontal focus"
                    : "Vertical focus"}
                </label>
                <span>
                  {cropAxis === "horizontal"
                    ? project.cropX
                    : (project.cropY ?? 50)}
                  %
                </span>
              </div>
              <input
                id="crop-position"
                disabled={!needsCrop}
                type="range"
                min={0}
                max={100}
                value={
                  cropAxis === "horizontal"
                    ? project.cropX
                    : (project.cropY ?? 50)
                }
                onChange={(e) =>
                  update(
                    cropAxis === "horizontal"
                      ? { cropX: Number(e.target.value) }
                      : { cropY: Number(e.target.value) },
                  )
                }
              />
              <p className="hint">
                {needsCrop
                  ? "Move the crop to keep your subject in frame. Fill crops the edges to cover the canvas."
                  : "Your source already matches this aspect ratio."}
              </p>
            </>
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
