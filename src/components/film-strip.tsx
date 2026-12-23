"use client";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  closestStill,
  coarseFirst,
  FILM_HEIGHT,
  filmPictures,
  filmStep,
  fillingPart,
} from "@/lib/film";
import { nameOf } from "@/lib/parts";
import { drawDemoArt } from "@/lib/render";
import type { TimelineView } from "@/lib/timeline";
import { activeCue, formatTime } from "@/lib/transcript";
import type { Project } from "@/lib/types";
import { useSourceStills } from "./use-source-stills";
import { useWidth } from "./use-width";
import styles from "./editor-timeline.module.css";

/** Sharp on the strip and in the glance, on phones as well. */
const STILL_SIZE = 240;
const KEPT_STILLS = 300;
/** The longest sides of the picture at the pointer. */
const GLANCE = { width: 160, height: 104 };

type Picture = HTMLCanvasElement;

/**
 * Pictures of the video along the timeline. A mouse pointer on the track gets
 * a larger one, with the time and the words that are said there.
 */
export function FilmStrip({
  project,
  sourceUrl,
  view,
  track,
  paused,
}: {
  project: Project;
  sourceUrl?: string;
  view: TimelineView;
  track: RefObject<HTMLElement | null>;
  /** Reads nothing, for example while the video plays. */
  paused: boolean;
}) {
  const { width: sourceWidth, height: sourceHeight, demo } = project;
  const ratio = sourceWidth / sourceHeight || 16 / 9;
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useWidth(canvas);
  const pointer = usePointerShare(track);
  const { start, end } = view;
  const step = width ? filmStep({ start, end }, width, ratio) : 0;
  const pictures = useMemo(
    () => (step ? filmPictures({ start, end }, step) : []),
    [start, end, step],
  );
  // Tenths of a second, so that a resting hand does not ask for another one.
  const glance =
    pointer === null
      ? null
      : Math.round((start + pointer * (end - start)) * 10) / 10;
  const wanted = useMemo(() => {
    const times = coarseFirst(pictures, step).map(({ time }) => time);
    return glance === null ? times : [glance, ...times];
  }, [pictures, step, glance]);
  const stills = useSourceStills(sourceUrl, wanted, paused, {
    size: STILL_SIZE,
    keep: KEPT_STILLS,
  });

  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context || !width) return;
    const density = window.devicePixelRatio || 1;
    context.canvas.width = Math.round(width * density);
    context.canvas.height = Math.round(FILM_HEIGHT * density);
    context.scale(density, density);
    context.imageSmoothingQuality = "high";
    const box = {
      // A hairline keeps similar pictures apart.
      width: (step / (end - start)) * width - 1,
      height: FILM_HEIGHT,
    };
    for (const picture of pictures) {
      const left = ((picture.start - start) / (end - start)) * width;
      const own = stills.get(picture.time);
      const still = own ?? closestStill(stills, picture.time);
      // What stands in for a picture until it is there looks like it.
      context.globalAlpha = own || demo ? 1 : 0.4;
      if (demo) drawDemo(context, picture.time, left, box);
      else if (still) drawFilling(context, still, left, box);
    }
  }, [pictures, stills, start, end, step, width, demo]);

  return (
    <>
      <canvas ref={canvas} className={styles.film} aria-hidden="true" />
      {glance !== null && width > 0 && (
        <Glance
          project={project}
          time={glance}
          left={pointer! * width}
          width={width}
          ratio={ratio}
          still={
            stills.get(glance) ?? closestStill<Picture>(stills, glance) ?? null
          }
        />
      )}
    </>
  );
}

type Box = { width: number; height: number };

function drawFilling(
  context: CanvasRenderingContext2D,
  still: Picture,
  left: number,
  box: Box,
) {
  const part = fillingPart(still, box);
  context.drawImage(
    still,
    part.x,
    part.y,
    part.width,
    part.height,
    left,
    0,
    box.width,
    box.height,
  );
}

function drawDemo(
  context: CanvasRenderingContext2D,
  time: number,
  left: number,
  box: Box,
) {
  context.save();
  context.beginPath();
  context.rect(left, 0, box.width, box.height);
  context.clip();
  context.translate(left, 0);
  drawDemoArt(context, time, box.width, box.height);
  context.restore();
}

/** Where a mouse is above an element, from 0 on the left to 1. */
function usePointerShare(ref: RefObject<HTMLElement | null>) {
  const [share, setShare] = useState<number | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const move = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      // Fingers cover it, and whoever drags watches the preview.
      const hovers = event.pointerType === "mouse" && !event.buttons;
      const at = (event.clientX - box.left) / box.width;
      setShare(hovers && at >= 0 && at <= 1 ? at : null);
    };
    const leave = () => setShare(null);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerdown", leave);
    element.addEventListener("pointerleave", leave);
    return () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerdown", leave);
      element.removeEventListener("pointerleave", leave);
    };
  }, [ref]);
  return share;
}

/** What is seen and said at the pointer, without moving the playhead. */
function Glance({
  project,
  time,
  left,
  width,
  ratio,
  still,
}: {
  project: Project;
  time: number;
  left: number;
  width: number;
  ratio: number;
  still: Picture | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = {
    width: Math.min(GLANCE.width, GLANCE.height * ratio),
    height: Math.min(GLANCE.height, GLANCE.width / ratio),
  };
  const { demo } = project;
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const box = { width: context.canvas.width, height: context.canvas.height };
    context.clearRect(0, 0, box.width, box.height);
    if (demo) drawDemoArt(context, time, box.width, box.height);
    else if (still) drawFilling(context, still, 0, box);
  }, [demo, still, time]);
  const words = activeCue(project.cues, time)?.text;
  const file = project.parts?.findLast(({ start }) => start <= time)?.name;
  const half = GLANCE.width / 2 + 7;
  return (
    <div
      className={styles.glance}
      aria-hidden="true"
      style={{
        left: Math.max(half - 14, Math.min(width - half + 14, left)),
        width: GLANCE.width + 14,
      }}
    >
      {(demo || still) && (
        <canvas
          ref={canvas}
          width={Math.round(size.width * 2)}
          height={Math.round(size.height * 2)}
          style={{ width: size.width, height: size.height }}
        />
      )}
      <strong>{formatTime(time, true)}</strong>
      {file && <small>{nameOf(file)}</small>}
      {words && <span>{words}</span>}
    </div>
  );
}
