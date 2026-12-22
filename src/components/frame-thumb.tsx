"use client";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { captionFontText, loadCaptionFont } from "@/lib/caption-fonts";
import { heuristicEmphasis } from "@/lib/emphasis";
import { getPicture, onPictureChange } from "@/lib/picture-registry";
import { drawFrame, outputSize } from "@/lib/render";
import { activeCue } from "@/lib/transcript";
import type { CaptionFont, Clip, Project } from "@/lib/types";

export type FrameSource = {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Changes when the source has a newly decoded picture. */
  mediaFrame: number;
  time: number;
  playing: boolean;
};

/** The playhead once it rests, so thumbnails never compete with playback. */
export function useRestingTime({ time, playing }: FrameSource) {
  const [resting, setResting] = useState(time);
  useEffect(() => {
    if (playing) return;
    const timer = setTimeout(() => setResting(time), 120);
    return () => clearTimeout(timer);
  }, [time, playing]);
  return resting;
}

/**
 * A still of the current moment for style thumbnails. It always has a caption
 * to show, even between captions or before there is a transcript.
 */
export function sampleMoment(
  project: Project,
  clip: Clip | undefined,
  time: number,
): { project: Project; clip?: Clip; time: number } {
  const cue = activeCue(project.cues, time) ??
    project.cues.find((entry) => !clip || entry.end > clip.start) ?? {
      id: "sample",
      text: "Make every word count",
      start: 0,
      end: 1,
    };
  const around = { start: Math.max(0, time - 1), end: time + 1 };
  const picked = heuristicEmphasis([cue]).get(cue.id);
  return {
    project: {
      ...project,
      words: undefined,
      motion: "none",
      cues: [{ ...picked, ...cue, ...around }],
    },
    clip: clip?.headline ? { ...clip, ...around, cuts: undefined } : undefined,
    time,
  };
}

/** Changes once the letters of a text can be drawn in a caption font. */
export function useCaptionFont(font: CaptionFont | undefined, text: string) {
  const [revision, setRevision] = useState(0);
  const wanted = hasFace(font) ? text : "";
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    loadCaptionFont(font, wanted).then(
      () => current && setRevision((before) => before + 1),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [font, wanted]);
  return revision;
}
const hasFace = (font?: CaptionFont) => !!font && font !== "auto";

/** Changes once the pictures that every frame of a project has can be drawn. */
export function useFixedPictures({ logo, artwork }: Project) {
  const loaded = () =>
    (logo && getPicture(logo) ? 1 : 0) +
    (artwork && getPicture(artwork) ? 2 : 0);
  return useSyncExternalStore(onPictureChange, loaded, () => 0);
}

/** One frame drawn by the real renderer, so a thumbnail is never a mock-up. */
export function FrameThumb({
  project,
  clip,
  time,
  source,
  picture,
  height = 200,
  className,
}: {
  project: Project;
  clip?: Clip;
  time: number;
  /** Draws from the video in the preview… */
  source?: Pick<FrameSource, "videoRef" | "mediaFrame">;
  /** …or from a picture that was taken from the source earlier. */
  picture?: HTMLCanvasElement | null;
  height?: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { captionFont } = project;
  const fontRevision = useCaptionFont(
    captionFont,
    hasFace(captionFont) ? captionFontText(project, clip) : "",
  );
  const pictures = useFixedPictures(project);
  const videoRef = source?.videoRef;
  const mediaFrame = source?.mediaFrame;
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const size = outputSize(project, height);
    if (element.width !== size.width) element.width = size.width;
    if (element.height !== size.height) element.height = size.height;
    drawFrame(
      context,
      picture ?? videoRef?.current ?? null,
      project,
      time,
      size.width,
      size.height,
      clip,
    );
  }, [
    project,
    clip,
    time,
    height,
    picture,
    videoRef,
    mediaFrame,
    pictures,
    fontRevision,
  ]);
  return (
    <canvas
      ref={canvas}
      className={className}
      style={{ aspectRatio: project.aspect.replace(":", "/") }}
      aria-hidden="true"
    />
  );
}
