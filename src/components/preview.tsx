"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { captionFontText, loadCaptionFont } from "@/lib/caption-fonts";
import { drawFrame, outputSize } from "@/lib/render";
import type { Clip, Project } from "@/lib/types";
export function Preview({
  project,
  clip,
  time,
  videoRef,
  playing = false,
  mediaFrame = 0,
}: {
  project: Project;
  /** Adds what belongs to one clip: its title, progress bar and cut words. */
  clip?: Clip;
  time: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  playing?: boolean;
  mediaFrame?: number;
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
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d");
    if (!context) return;
    const size = outputSize(project, 960);
    if (element.width !== size.width) element.width = size.width;
    if (element.height !== size.height) element.height = size.height;
    const started = performance.now();
    let frame = 0;
    const paint = (now: number) => {
      const frameTime = playing
        ? (videoRef.current?.currentTime ?? time + (now - started) / 1000)
        : time;
      drawFrame(
        context,
        videoRef.current,
        project,
        frameTime,
        size.width,
        size.height,
        clip,
      );
      if (playing) frame = requestAnimationFrame(paint);
    };
    paint(started);
    return () => cancelAnimationFrame(frame);
  }, [project, clip, time, videoRef, playing, mediaFrame, fontRevision]);
  return (
    <canvas
      ref={canvas}
      className="preview-canvas"
      style={{ aspectRatio: project.aspect.replace(":", "/") }}
      aria-label="Video preview with current framing and captions"
    />
  );
}
