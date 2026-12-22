import { ASPECTS, type Clip, type Project } from "./types";
import {
  frameRect,
  SPLIT_FOCUS,
  splitPanels,
  zoomFrameRect,
  type FrameRect,
} from "./framing";
import { drawBlurredBackdrop, gradeRegion } from "./backdrop";
import {
  captionSeam,
  drawCutaway,
  sharesFrame,
  shownCutaway,
} from "./broll-render";
import { drawCaption } from "./caption-render";
import { cropFocusAtTime, focusTime, halfFocusAtTime } from "./crop-motion";
import { drawLogo } from "./logo";
import {
  lookFilter,
  lookSteps,
  lookTints,
  supportsCanvasFilter,
} from "./looks";
import { motionZoom } from "./motion";
import {
  drawHandle,
  drawHeadline,
  drawProgressBar,
  drawVignette,
  type OverlayBox,
} from "./overlay-render";
import { shownSince } from "./picture-time";
import { changeAt } from "./transitions";
export function outputSize(project: Project, height = 1280) {
  const ratio = ASPECTS[project.aspect];
  return { width: Math.round((height * ratio) / 2) * 2, height };
}
type Source = HTMLVideoElement | HTMLCanvasElement;

function drawRect(ctx: CanvasRenderingContext2D, source: Source, r: FrameRect) {
  ctx.drawImage(source, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
}

/** What the sample project has instead of a video. */
export function drawDemoArt(
  ctx: CanvasRenderingContext2D,
  time: number,
  width: number,
  height: number,
) {
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, "#364946");
  g.addColorStop(0.5, "#182d2e");
  g.addColorStop(1, "#0c161b");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  const x = width * 0.5 + Math.sin(time * 0.2) * width * 0.15,
    y = height * 0.34;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, width * 0.6);
  glow.addColorStop(0, "#90a77655");
  glow.addColorStop(1, "#90a77600");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.translate(width * 0.5, height * 0.4);
  ctx.rotate(time * 0.05);
  ctx.strokeStyle = "#d4f77d";
  ctx.lineWidth = width * 0.003;
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.ellipse(
      0,
      0,
      width * 0.22,
      width * (0.07 + i * 0.021),
      i * 0.24,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = "#ffffff77";
  ctx.textAlign = "center";
  ctx.font = `${width * 0.026}px sans-serif`;
  ctx.fillText("CLIPRUNE  /  SAMPLE PROJECT", width * 0.5, height * 0.12);
}

let wholeSource = { start: 0, end: 0 };
/** Stand-in range when no clip is selected, stable between frames. */
function sourceRange(project: Project) {
  if (wholeSource.end !== project.duration)
    wholeSource = { start: 0, end: project.duration };
  return wholeSource;
}

type Size = { width: number; height: number };
type Drawn = {
  /** What shows a picture, and not a plain background around it. */
  picture: OverlayBox;
  /** The part of it that still needs the project's look. */
  ungraded: OverlayBox;
};
type Moment = {
  time: number;
  /** When the picture that is shown began, if the source cannot tell. */
  pictureTime?: number;
  range: Pick<Clip, "start" | "end" | "cuts">;
  change: ReturnType<typeof changeAt>;
};

function sizeOf(source: Source | null): Size | undefined {
  if (!source || ("readyState" in source && source.readyState < 2)) return;
  const [width, height] =
    "videoWidth" in source
      ? [source.videoWidth, source.videoHeight]
      : [source.width, source.height];
  return width && height ? { width, height } : undefined;
}

/** The video in an area of this size, laid out as the project says. */
function drawVideo(
  ctx: CanvasRenderingContext2D,
  video: Source,
  source: Size,
  project: Project,
  { time, pictureTime, range, change }: Moment,
  { width, height }: Size,
  {
    half,
    steps,
    filter,
  }: {
    /** A picture has the other half of the frame. */
    half: boolean;
    /** The look of what is drawn around a video that is shown as a whole. */
    steps: ReturnType<typeof lookSteps>;
    filter?: string;
  },
): Drawn {
  const area = { x: 0, y: 0, width, height };
  const mode = project.frameMode ?? "fill";
  const blurred = mode === "fit" && project.frameBackground === "blur";
  if (blurred) {
    const back = frameRect(source.width, source.height, width, height, "fill");
    drawBlurredBackdrop(ctx, video, back, width, height, steps);
  }
  if (filter) {
    ctx.save();
    ctx.filter = filter;
  }
  const shift = change.shift * width;
  const zoom = (project.cropZoom ?? 100) / 100;
  const motion =
    (mode === "fit" ? 1 : motionZoom(project, time, range)) * change.zoom;
  let drawn: OverlayBox;
  if (mode === "split") {
    const focus = [
      {
        x: project.splitX ?? SPLIT_FOCUS.x,
        y: project.splitY ?? SPLIT_FOCUS.y,
      },
      {
        x: project.splitX2 ?? SPLIT_FOCUS.x2,
        y: project.splitY2 ?? SPLIT_FOCUS.y2,
      },
    ];
    splitPanels(width, height).forEach((panel, index) => {
      const r = zoomFrameRect(
        frameRect(
          source.width,
          source.height,
          panel.width,
          panel.height,
          "fill",
          focus[index].x,
          focus[index].y,
          zoom,
        ),
        motion,
      );
      drawRect(ctx, video, { ...r, dx: panel.x + shift, dy: panel.y });
    });
    drawn = { ...area, x: shift };
  } else {
    const began =
      pictureTime ??
      (project.cropKeyframes?.length && "currentTime" in video
        ? shownSince(video)
        : undefined);
    const focus = (half ? halfFocusAtTime : cropFocusAtTime)(
      project,
      focusTime(project, time, began),
    );
    const r = zoomFrameRect(
      frameRect(
        source.width,
        source.height,
        width,
        height,
        mode,
        focus.x,
        focus.y,
        zoom,
      ),
      motion,
    );
    r.dx += shift;
    drawRect(ctx, video, r);
    drawn = { x: r.dx, y: r.dy, width: r.dw, height: r.dh };
  }
  if (filter) ctx.restore();
  return { picture: blurred ? area : drawn, ungraded: drawn };
}

/** The animated stand-in for the video of the sample project. */
function drawDemo(
  ctx: CanvasRenderingContext2D,
  project: Project,
  { time, range, change }: Moment,
  { width, height }: Size,
): Drawn {
  const area = { x: 0, y: 0, width, height };
  const shift = change.shift * width;
  const motion = motionZoom(project, time, range) * change.zoom;
  if (motion > 1 || shift) {
    ctx.save();
    ctx.translate(width / 2 + shift, height / 2);
    ctx.scale(motion, motion);
    ctx.translate(-width / 2, -height / 2);
  }
  drawDemoArt(ctx, time, width, height);
  if (motion > 1 || shift) ctx.restore();
  return { picture: area, ungraded: area };
}

/**
 * Paint one finished frame. Preview, direct export, compatibility recording and
 * cover images all call this, so what you see is what is written to the file.
 * Pass the clip for anything tied to it: its title, progress bar and cuts.
 * Returns where the text landed, so the editor can let people drag it.
 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  video: Source | null,
  project: Project,
  time: number,
  width: number,
  height: number,
  clip?: Clip,
  /** When the current picture began, for a source that is not a video element. */
  pictureTime?: number,
): { headline?: OverlayBox; caption?: OverlayBox } {
  ctx.direction = "ltr";
  ctx.fillStyle = project.backgroundColor ?? "#111817";
  ctx.fillRect(0, 0, width, height);
  const range = clip ?? sourceRange(project);
  const change = changeAt(project.transition, range, time);
  const moment = { time, pictureTime, range, change };
  const frame = { x: 0, y: 0, width, height };
  const steps = lookSteps(project);
  // Filtering each picture as it is drawn is cheapest. Browsers without canvas
  // filters color the finished picture area instead.
  const filter =
    steps.length && supportsCanvasFilter(ctx) ? lookFilter(steps) : undefined;
  const cutaway = shownCutaway(project, time);
  const [firstHalf, secondHalf] = splitPanels(width, height);
  // The second half of a split screen stays as it is beside a picture.
  const half =
    sharesFrame(cutaway) && project.frameMode !== "split"
      ? secondHalf
      : undefined;
  const area = half ?? frame;
  if (half) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(half.x, half.y, half.width, half.height);
    ctx.clip();
    ctx.translate(half.x, half.y);
  }
  const source = sizeOf(video);
  let drawn: Drawn[] = [];
  if (video && source)
    drawn = [
      drawVideo(ctx, video, source, project, moment, area, {
        half: !!half,
        // Under a picture that fades, all of it gets its look at the end.
        steps: cutaway && !half && !filter ? [] : steps,
        filter,
      }),
    ];
  else if (project.demo) drawn = [drawDemo(ctx, project, moment, area)];
  if (half) {
    ctx.restore();
    const move = (box: OverlayBox) => ({
      ...box,
      x: box.x + half.x,
      y: box.y + half.y,
    });
    drawn = drawn.map(({ picture, ungraded }) => ({
      picture: move(picture),
      ungraded: move(ungraded),
    }));
  }
  if (filter && !source && project.demo) {
    ctx.save();
    ctx.filter = filter;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.restore();
  }
  if (cutaway) {
    drawCutaway(ctx, cutaway, time, width, height, filter);
    drawn = half
      ? [...drawn, { picture: firstHalf, ungraded: firstHalf }]
      : [{ picture: frame, ungraded: frame }];
  }
  if (drawn.length) {
    if (steps.length && !filter)
      for (const { ungraded } of drawn) gradeRegion(ctx, steps, ungraded);
    for (const tint of lookTints(project)) {
      ctx.save();
      ctx.globalCompositeOperation = tint.mode;
      ctx.globalAlpha = tint.alpha;
      ctx.fillStyle = tint.color;
      for (const { picture } of drawn)
        ctx.fillRect(picture.x, picture.y, picture.width, picture.height);
      ctx.restore();
    }
    drawVignette(ctx, project.vignette, width, height);
  }
  if (change.veil) {
    ctx.save();
    ctx.globalAlpha = change.veil.opacity;
    ctx.fillStyle = change.veil.color;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
  const logo = drawLogo(ctx, project, width, height);
  const handle = drawHandle(ctx, project, width, height, logo);
  const marks = [logo, handle].filter((mark) => mark !== undefined);
  drawProgressBar(ctx, project, range, time, width, height);
  const headline =
    clip && drawHeadline(ctx, project, clip, time, width, height, marks);
  const seam = captionSeam(project, cutaway, width, height);
  const captioned =
    seam === undefined ? project : { ...project, captionPosition: seam };
  const caption = drawCaption(ctx, captioned, time, width, height, clip);
  return { headline, caption };
}
