"use client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { cutoutAt } from "@/lib/behind-people";
import type { Films } from "@/lib/broll-render";
import { loadFonts, neededFonts, type NeededFont } from "@/lib/caption-fonts";
import { clipIn, shownLanguage } from "@/lib/clip-languages";
import {
  cutoutNews,
  NO_NEWS,
  onCutoutNews,
  restingCut,
  type CutoutNews,
} from "@/lib/cutout-state";
import { heuristicEmphasis } from "@/lib/emphasis";
import { idiomOf } from "@/lib/idiom";
import { getPicture, onPictureChange } from "@/lib/picture-registry";
import { drawFrame, outputSize } from "@/lib/render";
import { activeCue } from "@/lib/transcript";
import type { Clip, Project } from "@/lib/types";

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
  const written = clip && clipIn(clip, shownLanguage(project));
  const picked = heuristicEmphasis([cue], idiomOf(project.cues)).get(cue.id);
  return {
    project: {
      ...project,
      words: undefined,
      motion: "none",
      cues: [{ ...picked, ...cue, ...around }],
    },
    clip: written?.headline
      ? { ...written, ...around, cuts: undefined, texts: undefined }
      : undefined,
    time,
  };
}

/** Changes once a canvas can draw these letters in their fonts. */
export function useFonts(needed: readonly NeededFont[]) {
  const [revision, setRevision] = useState(0);
  const wanted = JSON.stringify(needed);
  useEffect(() => {
    const fonts = JSON.parse(wanted) as NeededFont[];
    if (!fonts.length) return;
    let current = true;
    loadFonts(fonts).then(
      () => current && setRevision((before) => before + 1),
      // A readable fallback is there meanwhile; exporting reports the problem.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [wanted]);
  return revision;
}
/** The same for everything that is written on a clip. */
export function useClipFonts(
  { captionFont, captionNames, cues, handle, speakers }: Project,
  clip?: Clip,
) {
  return useFonts(
    useMemo(
      () =>
        neededFonts(
          { captionFont, captionNames, cues, handle, speakers },
          clip,
        ),
      [captionFont, captionNames, cues, handle, speakers, clip],
    ),
  );
}

/** Changes once the pictures that every frame of a project has can be drawn. */
export function useFixedPictures({ logo, artwork, behindPicture }: Project) {
  const loaded = () =>
    (logo && getPicture(logo) ? 1 : 0) +
    (artwork && getPicture(artwork) ? 2 : 0) +
    (behindPicture && getPicture(behindPicture) ? 4 : 0);
  return useSyncExternalStore(onPictureChange, loaded, () => 0);
}

const noNews = () => NO_NEWS;
/** Whether the preview can find people, or could if it had a moment. */
const isFinding = ({ resting, problem }: CutoutNews) => !!resting && !problem;
/** One frame drawn by the real renderer, so a thumbnail is never a mock-up. */
export function FrameThumb({
  project,
  clip,
  time,
  source,
  picture,
  films,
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
  /** Without these, videos among the cutaways are seen as they begin. */
  films?: Films;
  height?: number;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Something of the same clip was drawn here already. */
  const isDrawn = useRef(false);
  const fontRevision = useClipFonts(project, clip);
  const pictures = useFixedPictures(project);
  const videoRef = source?.videoRef;
  const mediaFrame = source?.mediaFrame;
  const isLive = !!videoRef && !picture;
  const news = useSyncExternalStore(
    onCutoutNews,
    isLive ? cutoutNews : noNews,
    noNews,
  );
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const video = videoRef?.current;
    const cut = picture ? undefined : restingCut(news, video, time);
    const size = outputSize(project, height);
    const isSame =
      element.width === size.width && element.height === size.height;
    // The preview is just finding out who is there, and tells it soon.
    const isComing =
      !picture &&
      !!video &&
      !cut &&
      isFinding(news) &&
      !!cutoutAt(project, clip, time);
    if (isComing && isSame && isDrawn.current) return;
    if (!isSame) Object.assign(element, size);
    isDrawn.current = true;
    drawFrame(
      context,
      cut?.picture ?? picture ?? video ?? null,
      // A still shows where views are, and not how they get there.
      { ...project, splitChange: "cut" },
      time,
      size.width,
      size.height,
      clip,
      { films, ...cut },
    );
  }, [
    project,
    clip,
    time,
    height,
    picture,
    films,
    videoRef,
    mediaFrame,
    news,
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
