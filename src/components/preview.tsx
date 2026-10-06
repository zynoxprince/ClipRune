"use client";
import { useEffect, useRef, type RefObject } from "react";
import { drawFrame, outputSize } from "@/lib/render";
import type { Project } from "@/lib/types";
export function Preview({
  project,
  time,
  videoRef,
  playing = false,
  mediaFrame = 0,
}: {
  project: Project;
  time: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  playing?: boolean;
  mediaFrame?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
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
      );
      if (playing) frame = requestAnimationFrame(paint);
    };
    paint(started);
    return () => cancelAnimationFrame(frame);
  }, [project, time, videoRef, playing, mediaFrame]);
  return (
    <canvas
      ref={canvas}
      className="preview-canvas"
      style={{ aspectRatio: project.aspect.replace(":", "/") }}
      aria-label="Video preview with current framing and captions"
    />
  );
}
