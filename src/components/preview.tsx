"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { captionFontText, loadCaptionFont } from "@/lib/caption-fonts";
import { drawFrame, outputSize, type FrameTexts } from "@/lib/render";
import type { OverlayBox } from "@/lib/overlay-render";
import type { Clip, Project } from "@/lib/types";

/** Where the parts of a resting frame are, as shares of it. */
export type TextPlacement = FrameTexts;
const NO_TEXT: TextPlacement = {};
/** Canvas pixels to shares of the frame, whatever size it is shown at. */
const asShares = (
  box: OverlayBox | undefined,
  { width, height }: { width: number; height: number },
): OverlayBox | undefined =>
  box && {
    x: box.x / width,
    y: box.y / height,
    width: box.width / width,
    height: box.height / height,
  };

export function Preview({
  project,
  clip,
  time,
  videoRef,
  playing = false,
  speed = 1,
  mediaFrame = 0,
  onText,
}: {
  project: Project;
  /** Adds what belongs to one clip: its title, progress bar and cut words. */
  clip?: Clip;
  time: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  playing?: boolean;
  speed?: number;
  mediaFrame?: number;
  /** Tells what can be grabbed, whenever the picture rests. */
  onText?: (text: TextPlacement) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fontRevision, setFontRevision] = useState(0);
  const { captionFont, cues, handle } = project;
  useEffect(() => {
    if (!captionFont || captionFont === "auto") return;
    let current = true;
    void loadCaptionFont(
      captionFont,
      captionFontText({ cues, handle }, clip),
    ).then(
      () => current && setFontRevision((revision) => revision + 1),
      // The preview keeps a readable fallback; exporting reports the problem.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [captionFont, cues, handle, clip]);
  const report = useRef(onText);
  useEffect(() => {
    report.current = onText;
  });
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d");
    if (!context) return;
    const size = outputSize(project, 960);
    if (element.width !== size.width) element.width = size.width;
    if (element.height !== size.height) element.height = size.height;
    const started = performance.now();
    // A resting picture in the middle of a change would be dark or half gone.
    const shown = playing ? project : { ...project, transition: undefined };
    let frame = 0;
    const paint = (now: number) => {
      const frameTime = playing
        ? (videoRef.current?.currentTime ??
          time + ((now - started) / 1000) * speed)
        : time;
      const text = drawFrame(
        context,
        videoRef.current,
        shown,
        frameTime,
        size.width,
        size.height,
        clip,
      );
      if (playing) frame = requestAnimationFrame(paint);
      else
        report.current?.({
          headline: asShares(text.headline, size),
          caption: asShares(text.caption, size),
          wave: asShares(text.wave, size),
        });
    };
    if (playing) report.current?.(NO_TEXT);
    paint(started);
    return () => cancelAnimationFrame(frame);
  }, [project, clip, time, videoRef, playing, speed, mediaFrame, fontRevision]);
  return (
    <canvas
      ref={canvas}
      className="preview-canvas"
      style={{ aspectRatio: project.aspect.replace(":", "/") }}
      aria-label="Video preview with current framing and captions"
    />
  );
}
