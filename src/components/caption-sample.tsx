"use client";
import { useEffect, useRef } from "react";
import { drawCaption } from "@/lib/caption-render";
import { createProject, type CaptionStyle, type Project } from "@/lib/types";
import { useFonts } from "./frame-thumb";

const SIZE = { width: 124, height: 50 };
const DENSITY = 2;

/** A caption style with the font and colors in use, drawn as in the video. */
export function CaptionSample({
  project,
  style,
  text,
}: {
  project: Project;
  style: CaptionStyle;
  text: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { accent, captionColor, captionFont, captionCase, captionOutline } =
    project;
  const fontRevision = useFonts(
    captionFont && captionFont !== "auto" ? [[captionFont, text]] : [],
  );
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const { width, height } = context.canvas;
    // One second for each word, stopped where the style can be seen best.
    const words = text.split(" ").length;
    const time = Math.floor(words / 2) + 0.5;
    context.clearRect(0, 0, width, height);
    drawCaption(
      context,
      {
        ...createProject("Sample", words, "", width, height),
        cues: [{ id: "sample", start: 0, end: words, text }],
        captionStyle: style,
        captionPosition: 50,
        fontSize: 10.5,
        accent,
        captionColor,
        captionFont,
        captionCase,
        captionOutline,
      },
      time,
      width,
      height,
    );
  }, [
    style,
    text,
    accent,
    captionColor,
    captionFont,
    captionCase,
    captionOutline,
    fontRevision,
  ]);
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={text}
      width={SIZE.width * DENSITY}
      height={SIZE.height * DENSITY}
    />
  );
}
