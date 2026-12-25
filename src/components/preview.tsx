"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  cutoutAt,
  cutoutSoon,
  needsCutouts,
  peopleArea,
} from "@/lib/behind-people";
import { missingTool } from "@/lib/connection";
import type { CutoutPlayer } from "@/lib/cutout-player";
import { endCutoutNews, tellCutoutNews, tellResting } from "@/lib/cutout-state";
import { createFilmPlayer, type FilmPlayer } from "@/lib/film-player";
import { drawFrame, outputSize, type FrameTexts } from "@/lib/render";
import type { OverlayBox } from "@/lib/overlay-render";
import { standing } from "@/lib/text-render";
import type { Clip, Project } from "@/lib/types";
import { isLate, itsPicture } from "@/lib/video-moves";
import { useClipFonts } from "./frame-thumb";

/** Where the parts of a resting frame are, as shares of it. */
export type TextPlacement = FrameTexts;
const NO_TEXT: TextPlacement = {};
/** Canvas pixels to shares of the frame, whatever size it is shown at. */
const asShares = (
  box: OverlayBox,
  { width, height }: { width: number; height: number },
): OverlayBox => ({
  x: box.x / width,
  y: box.y / height,
  width: box.width / width,
  height: box.height / height,
});

export function Preview({
  project,
  clip,
  time,
  videoRef,
  playing = false,
  speed = 1,
  mediaFrame = 0,
  isCovered = false,
  onText,
}: {
  project: Project;
  /** Adds what belongs to one clip, such as its title, texts and cut words. */
  clip?: Clip;
  time: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  playing?: boolean;
  speed?: number;
  mediaFrame?: number;
  /** Something else shows the same video, so this stays as it is until then. */
  isCovered?: boolean;
  /** Tells what can be grabbed, whenever the picture rests. */
  onText?: (text: TextPlacement) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The video whose picture is seen here, if there is any. */
  const seen = useRef("");
  /** There is no picture at all. */
  const blank = useRef(true);
  const fontRevision = useClipFonts(project, clip);
  const report = useRef(onText);
  useEffect(() => {
    report.current = onText;
  });
  const films = useRef<FilmPlayer>(undefined);
  /** Draws what has come after the picture that is there. */
  const drawAgain = useRef<() => void>(undefined);
  const hasFilms = !!project.broll?.some(({ film }) => film);
  useEffect(() => {
    if (!hasFilms) return;
    const player = createFilmPlayer(project.id, () => drawAgain.current?.());
    films.current = player;
    return () => {
      films.current = undefined;
      player.close();
    };
  }, [project.id, hasFilms]);
  const people = useRef<CutoutPlayer>(undefined);
  const hasPeople = useLingering(needsCutouts(project, clip)) && !isCovered;
  useEffect(() => {
    if (!hasPeople) return;
    let player: CutoutPlayer | undefined;
    let isOver = false;
    const open = async () => {
      tellCutoutNews({ isLoading: true, problem: undefined });
      try {
        const { createCutoutPlayer } = await import("@/lib/cutout-player");
        if (isOver) return;
        player = createCutoutPlayer({
          onPicture: () => drawAgain.current?.(),
          onState: tellCutoutNews,
        });
        people.current = player;
        tellCutoutNews({ isLoading: false, retry: player.retry });
        drawAgain.current?.();
      } catch {
        if (isOver) return;
        const problem = missingTool("What finds people in a picture");
        tellCutoutNews({ isLoading: false, problem, retry: () => void open() });
      }
    };
    void open();
    return () => {
      isOver = true;
      people.current = undefined;
      player?.close();
      endCutoutNews();
    };
  }, [hasPeople]);
  useEffect(() => {
    const element = canvas.current;
    if (!element || isCovered) return;
    const context = element.getContext("2d");
    if (!context) return;
    const video = videoRef.current;
    const size = outputSize(project, 960);
    if (element.width !== size.width || element.height !== size.height) {
      // This also wipes it.
      Object.assign(element, size);
      seen.current = "";
      blank.current = true;
    }
    const started = performance.now();
    // A resting picture in the middle of a change would be dark or half gone,
    // and so would a text that is only just coming.
    const shown: Project = playing
      ? project
      : { ...project, transition: undefined, splitChange: "cut" };
    const written =
      playing || !clip?.texts ? clip : { ...clip, texts: standing(clip.texts) };
    let frame = 0;
    let isOver = false;
    const paint = (now: number) => {
      if (playing) frame = requestAnimationFrame(paint);
      const isReady =
        !!video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      // On its way to another moment, a video has no picture. Until it is
      // there, the one before stays: a dark one would flicker at every cut.
      const isUnderway =
        !!video && ((video.seeking && !isReady) || isLate(video));
      const isKept = isUnderway && video.currentSrc === seen.current;
      if (isKept && !people.current?.hasNews()) return;
      const frameTime = playing
        ? (video?.currentTime ?? time + ((now - started) / 1000) * speed)
        : time;
      films.current?.follow({
        items: project.broll ?? [],
        clip,
        time: frameTime,
        speed: playing ? speed : 0,
      });
      if (films.current?.isUnderway() && !blank.current) return;
      const cut =
        video &&
        people.current?.follow(video, {
          wishes: (playing ? cutoutSoon : cutoutAt)(shown, clip, frameTime),
          area: peopleArea(project),
          ...{ isThere: isReady && !isUnderway, isResting: !playing },
        });
      const isComing = isKept || people.current?.isUnderway();
      if (!cut && isComing && !blank.current) return;
      const isSeen = cut || (isReady && !project.audioOnly);
      seen.current = isSeen ? video!.currentSrc : "";
      blank.current = false;
      const text = drawFrame(
        context,
        cut?.picture ?? video,
        shown,
        frameTime,
        size.width,
        size.height,
        written,
        { films: films.current?.picture, ...cut },
      );
      if (playing) return;
      if (people.current && video) tellResting(video, cut || undefined);
      const place = (box?: OverlayBox) => box && asShares(box, size);
      report.current?.({
        headline: place(text.headline),
        caption: place(text.caption),
        wave: place(text.wave),
        texts: text.texts?.map((drawn) => ({
          ...drawn,
          box: asShares(drawn.box, size),
        })),
      });
    };
    // While somebody drags the playhead, it goes on right after that.
    const arrived = async () => {
      if (video) await itsPicture(video);
      if (!isOver) paint(performance.now());
    };
    if (playing) report.current?.(NO_TEXT);
    else {
      video?.addEventListener("seeked", arrived);
      drawAgain.current = () => paint(performance.now());
    }
    paint(started);
    if (!playing && video && isLate(video)) void arrived();
    return () => {
      isOver = true;
      drawAgain.current = undefined;
      cancelAnimationFrame(frame);
      video?.removeEventListener("seeked", arrived);
    };
  }, [
    project,
    clip,
    time,
    videoRef,
    playing,
    speed,
    mediaFrame,
    isCovered,
    fontRevision,
  ]);
  return (
    <canvas
      ref={canvas}
      className="preview-canvas"
      style={{ aspectRatio: project.aspect.replace(":", "/") }}
      aria-label="Video preview with current framing and captions"
    />
  );
}

/** So long, in milliseconds, something is kept that nobody needs anymore. */
const LINGER = 20_000;
/**
 * Whether something is needed, or was until a moment ago. Whoever compares two
 * settings goes back and forth, and should not have to wait each time.
 */
function useLingering(isNeeded: boolean): boolean {
  const [wasNeeded, setWasNeeded] = useState(isNeeded);
  useEffect(() => {
    if (isNeeded === wasNeeded) return;
    const timer = setTimeout(
      () => setWasNeeded(isNeeded),
      isNeeded ? 0 : LINGER,
    );
    return () => clearTimeout(timer);
  }, [isNeeded, wasNeeded]);
  return isNeeded || wasNeeded;
}
