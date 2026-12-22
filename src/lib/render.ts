import { ASPECTS, type Clip, type Project } from "./types";
import { movementIn } from "./appearance";
import { artworkOf, behindArtwork } from "./artwork";
import { frameRect, zoomFrameRect, type FrameRect } from "./framing";
import {
  drawBlurredBackdrop,
  drawStillBackdrop,
  gradeRegion,
} from "./backdrop";
import {
  captionSeam,
  cutawayArea,
  drawCutaway,
  sharesFrame,
  shownCutaway,
} from "./broll-render";
import { drawCaption } from "./caption-render";
import { cropFocusAtTime, focusTime, halfFocusAtTime } from "./crop-motion";
import type { ClipRange } from "./cuts";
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
  HEADLINE_DEFAULTS,
  roundedRect,
  type OverlayBox,
} from "./overlay-render";
import { frameBackground, pictureArea, textColumn } from "./picture-area";
import { shownSince } from "./picture-time";
import { smallOne } from "./split-panels";
import { isShared, panelsAt, splitPlaces } from "./split-view";
import { drawTexts, type DrawnText } from "./text-render";
import { changeAt } from "./transitions";
import { drawWave } from "./wave-render";
export function outputSize(project: Project, height = 1280) {
  const ratio = ASPECTS[project.aspect];
  return { width: Math.round((height * ratio) / 2) * 2, height };
}
type Source = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;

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
  picture: OverlayBox & { radius?: number };
  /** The part of it that still needs the project's look. */
  ungraded?: OverlayBox;
};
/** Shares of a card's short side. */
const CARD_CORNERS = 0.055;
const CARD_SHADOW = 0.09;
type Moment = {
  time: number;
  /** The moment that says where the picture is aimed. */
  aimed: number;
  range: ClipRange;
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
  moment: Moment,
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
  if (mode === "split") {
    drawViews(ctx, video, source, project, moment, area, { filter });
    const drawn = { ...area, x: moment.change.shift * width };
    return { picture: drawn, ungraded: drawn };
  }
  const { time, aimed, range, change } = moment;
  // Beside a picture there is no room for a card and what is around it.
  const card =
    mode === "card" && !half ? pictureArea(project, width, height) : undefined;
  const blurred =
    (mode === "fit" || !!card) && frameBackground(project) === "blur";
  if (blurred) {
    const back = frameRect(source.width, source.height, width, height, "fill");
    if (project.audioOnly)
      drawStillBackdrop(ctx, behindArtwork(video), back, width, height, steps);
    else drawBlurredBackdrop(ctx, video, back, width, height, steps);
  }
  if (filter && !card) {
    ctx.save();
    ctx.filter = filter;
  }
  const shift = change.shift * width;
  const zoom = (project.cropZoom ?? 100) / 100;
  const motion =
    (mode === "fit" ? 1 : motionZoom(project, time, range)) * change.zoom;
  const focus = (half ? halfFocusAtTime : cropFocusAtTime)(project, aimed);
  const place = card ?? area;
  const r = zoomFrameRect(
    frameRect(
      source.width,
      source.height,
      place.width,
      place.height,
      mode === "fit" ? "fit" : "fill",
      focus.x,
      focus.y,
      zoom,
    ),
    motion,
  );
  r.dx += place.x + shift;
  r.dy += place.y;
  if (card) {
    const picture = drawCard(ctx, video, r, { steps, filter });
    return { picture: blurred ? area : picture };
  }
  drawRect(ctx, video, r);
  const drawn = { x: r.dx, y: r.dy, width: r.dw, height: r.dh };
  if (filter) ctx.restore();
  return { picture: blurred ? area : drawn, ungraded: drawn };
}

/** The views of a split screen, or only one of them. */
function drawViews(
  ctx: CanvasRenderingContext2D,
  video: Source,
  source: Size,
  project: Project,
  { time, aimed, range, change }: Moment,
  { width, height }: Size,
  { filter, only }: { filter?: string; only?: 0 | 1 },
) {
  const motion = motionZoom(project, time, range) * change.zoom;
  const views = splitPlaces(project, aimed, width, height)
    .filter((_, index) => only === undefined || index === only)
    // Whatever lies on top of the other one comes last.
    .sort((a, b) => Number(!!a.place.radius) - Number(!!b.place.radius));
  for (const { place, focus, zoom } of views) {
    const crop = zoomFrameRect(
      frameRect(
        source.width,
        source.height,
        place.width,
        place.height,
        "fill",
        focus.x,
        focus.y,
        zoom,
      ),
      motion,
    );
    const r = { ...crop, dx: place.x + change.shift * width, dy: place.y };
    if (place.radius) {
      drawCard(ctx, video, r, { radius: place.radius, filter });
      continue;
    }
    if (filter) {
      ctx.save();
      ctx.filter = filter;
    }
    drawRect(ctx, video, r);
    if (filter) ctx.restore();
  }
}

let cardCanvas: HTMLCanvasElement | undefined;
/** The video with round corners and a shadow, in its final colors. */
function drawCard(
  ctx: CanvasRenderingContext2D,
  video: Source,
  r: FrameRect,
  {
    radius = Math.min(r.dw, r.dh) * CARD_CORNERS,
    steps = [],
    filter,
  }: {
    radius?: number;
    /** Absent if it gets its look later, with everything around it. */
    steps?: ReturnType<typeof lookSteps>;
    filter?: string;
  },
): Drawn["picture"] {
  const short = Math.min(r.dw, r.dh);
  const shape = () => roundedRect(ctx, r.dx, r.dy, r.dw, r.dh, radius);
  ctx.save();
  ctx.shadowColor = "#0000008c";
  ctx.shadowBlur = short * CARD_SHADOW;
  ctx.shadowOffsetY = (short * CARD_SHADOW) / 3;
  ctx.fillStyle = "#000000";
  shape();
  ctx.fill();
  ctx.restore();
  ctx.save();
  shape();
  ctx.clip();
  if (filter) ctx.filter = filter;
  if (steps.length && !filter) {
    // Only the card itself may change its colors, not what its corners show.
    cardCanvas ??= document.createElement("canvas");
    cardCanvas.width = r.dw;
    cardCanvas.height = r.dh;
    const layer = cardCanvas.getContext("2d", { willReadFrequently: true });
    if (layer) {
      drawRect(layer, video, { ...r, dx: 0, dy: 0 });
      gradeRegion(layer, steps, { x: 0, y: 0, width: r.dw, height: r.dh });
      ctx.drawImage(cardCanvas, r.dx, r.dy);
    }
  } else drawRect(ctx, video, r);
  ctx.restore();
  return { x: r.dx, y: r.dy, width: r.dw, height: r.dh, radius };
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

/** Where the things are that can be dragged, in canvas pixels. */
export type FrameTexts = {
  headline?: OverlayBox;
  caption?: OverlayBox;
  wave?: OverlayBox;
  /** What somebody has written on the picture, the topmost last. */
  texts?: DrawnText[];
};

/**
 * Paint one finished frame. Preview, direct export, compatibility recording and
 * cover images all call this, so what you see is what is written to the file.
 * Pass the clip for anything tied to it: its title, texts, progress bar and
 * cuts. Returns where text and the wave landed, so that people can drag them.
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
): FrameTexts {
  ctx.direction = "ltr";
  ctx.fillStyle = project.backgroundColor ?? "#111817";
  ctx.fillRect(0, 0, width, height);
  const range = clip ?? sourceRange(project);
  const change = changeAt(project.transition, range, time);
  const track = project[movementIn(project)];
  const began =
    pictureTime ??
    (track?.length && video && "currentTime" in video
      ? shownSince(video)
      : undefined);
  const aimed = focusTime(track, time, began);
  const moment = { time, aimed, range, change };
  const frame = { x: 0, y: 0, width, height };
  const steps = lookSteps(project);
  // Filtering each picture as it is drawn is cheapest. Browsers without canvas
  // filters color the finished picture area instead.
  const filter =
    steps.length && supportsCanvasFilter(ctx) ? lookFilter(steps) : undefined;
  const cutaway = shownCutaway(project, time);
  const beside = sharesFrame(cutaway);
  const panels = panelsAt(project, aimed, width, height);
  // The other view of a split screen stays as it is beside a picture.
  const half = beside && !isShared(project, aimed) ? panels[1] : undefined;
  const area = half ?? frame;
  if (half) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(half.x, half.y, half.width, half.height);
    ctx.clip();
    ctx.translate(half.x, half.y);
  }
  const shown = project.audioOnly ? (artworkOf(project) ?? null) : video;
  const source = sizeOf(shown);
  let drawn: Drawn[] = [];
  if (shown && source)
    drawn = [
      drawVideo(ctx, shown, source, project, moment, area, {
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
      ungraded: ungraded && move(ungraded),
    }));
  }
  if (filter && !source && project.demo) {
    ctx.save();
    ctx.filter = filter;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.restore();
  }
  if (cutaway) {
    const place = cutawayArea(project, cutaway, aimed, width, height);
    drawCutaway(ctx, cutaway, time, width, height, place, filter);
    const only = beside ? smallOne(panels) : undefined;
    if (only !== undefined && shown && source)
      drawViews(ctx, shown, source, project, moment, frame, { filter, only });
    drawn = half
      ? [...drawn, { picture: place, ungraded: place }]
      : [{ picture: frame, ungraded: frame }];
  }
  if (drawn.length) {
    if (steps.length && !filter)
      for (const { ungraded } of drawn)
        if (ungraded) gradeRegion(ctx, steps, ungraded);
    for (const tint of lookTints(project)) {
      ctx.save();
      ctx.globalCompositeOperation = tint.mode;
      ctx.globalAlpha = tint.alpha;
      ctx.fillStyle = tint.color;
      for (const { picture } of drawn) {
        const { x, y, width, height, radius } = picture;
        if (!radius) ctx.fillRect(x, y, width, height);
        else {
          roundedRect(ctx, x, y, width, height, radius);
          ctx.fill();
        }
      }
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
  const small = cornerPanel(project, panels, aimed, cutaway);
  const marks = [logo, handle, small].filter((mark) => mark !== undefined);
  drawProgressBar(ctx, project, range, time, width, height);
  const wave = drawWave(ctx, project, range, time, width, height);
  const column = textColumn(project, width, height);
  const headline =
    clip &&
    inColumn(ctx, project, column, width, (words) =>
      drawHeadline(
        ctx,
        words,
        clip,
        time,
        column.width,
        height,
        marks.map((mark) => ({ ...mark, x: mark.x - column.x })),
      ),
    );
  const seam = captionSeam(project, cutaway, aimed, width, height);
  const captioned =
    seam === undefined ? project : { ...project, captionPosition: seam };
  const lines =
    (small && besideSmall(small, captioned.captionPosition, width, height)) ??
    column;
  const caption = inColumn(ctx, captioned, lines, width, (words) =>
    drawCaption(ctx, words, time, lines.width, height, clip),
  );
  const texts = drawTexts(
    ctx,
    project,
    clip?.texts,
    range,
    time,
    width,
    height,
  );
  return { headline, caption, wave, texts };
}

/** The view that lies on the other one, unless a picture covers both. */
function cornerPanel(
  project: Project,
  panels: ReturnType<typeof panelsAt>,
  time: number,
  cutaway: ReturnType<typeof shownCutaway>,
) {
  if (!isShared(project, time) || (cutaway && !sharesFrame(cutaway))) return;
  const small = smallOne(panels);
  return small === undefined ? undefined : panels[small];
}
/** Captions of this many lines still fit beside a small view. */
const CAPTION_LINES = 0.12;
/** Less of the frame than this is too narrow for captions, in shares. */
const NARROW = 0.4;
/** Where captions stay in the middle and next to a small view, not on it. */
function besideSmall(
  { x, y, width: wide, height: high }: OverlayBox,
  position: number,
  width: number,
  height: number,
): ReturnType<typeof textColumn> | undefined {
  const line = (height * position) / 100;
  const around = height * CAPTION_LINES;
  if (line + around < y || line - around > y + high) return;
  const middle = width / 2;
  const free = Math.min(Math.abs(x - middle), Math.abs(x + wide - middle)) * 2;
  if (free < width * NARROW) return;
  return { x: middle - free / 2, width: free };
}

/** Words in a part of the frame, with letters as big as in all of it. */
function inColumn(
  ctx: CanvasRenderingContext2D,
  project: Project,
  column: ReturnType<typeof textColumn>,
  width: number,
  draw: (words: Project) => OverlayBox | undefined,
): OverlayBox | undefined {
  if (column.width === width) return draw(project);
  const { fontSize, headlineSize = HEADLINE_DEFAULTS.size } = project;
  const scale = width / column.width;
  ctx.save();
  ctx.translate(column.x, 0);
  const box = draw({
    ...project,
    fontSize: fontSize * scale,
    headlineSize: headlineSize * scale,
  });
  ctx.restore();
  return box && { ...box, x: box.x + column.x };
}
