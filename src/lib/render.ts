import { ASPECTS, type Clip, type Project } from "./types";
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
import {
  croppedPictures,
  frameBackground,
  pictureArea,
  textColumn,
} from "./picture-area";
import { shownSince } from "./picture-time";
import { cropRect } from "./pictures";
import { drawingAt, glideAt, mix, type DrawnView } from "./scene-motion";
import { smallOne } from "./split-panels";
import { followedAt, isShared, panelsAt, splitPlaces } from "./split-view";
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
  if (mode === "split")
    return drawSplit(ctx, video, source, project, moment, area, {
      steps,
      filter,
    });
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
    mode === "fit"
      ? frameRect(source.width, source.height, width, height, "fit")
      : cropRect(croppedPictures(project, half), source, place, focus, zoom),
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

/** Both views of a split screen, only one of them, or the way in between. */
function drawSplit(
  ctx: CanvasRenderingContext2D,
  video: Source,
  source: Size,
  project: Project,
  { time, aimed, range, change }: Moment,
  { width, height }: Size,
  { steps, filter }: { steps: ReturnType<typeof lookSteps>; filter?: string },
): Drawn {
  const area = { x: 0, y: 0, width, height };
  const { views, behind, moving } = drawingAt(
    project,
    source,
    aimed,
    area,
    range,
    {
      motion: motionZoom(project, time, range) * change.zoom,
      whole: change.zoom,
    },
  );
  const shift = change.shift * width;
  const blurred = !!behind.length && frameBackground(project) === "blur";
  // With views that come and go, everything gets its look at the end.
  const own = moving && !filter ? [] : steps;
  for (const { opacity, ...focus } of blurred ? behind : []) {
    const back = cropRect(project, source, area, focus);
    ctx.save();
    ctx.globalAlpha = opacity;
    drawBlurredBackdrop(ctx, video, back, width, height, own);
    ctx.restore();
  }
  for (const view of views) drawView(ctx, video, view, { shift, filter });
  const all = { ...area, x: shift };
  if (!behind.length || moving)
    return { picture: blurred ? area : all, ungraded: blurred ? area : all };
  const [{ place }] = views;
  const drawn = { ...place, x: place.x + shift };
  return { picture: blurred ? area : drawn, ungraded: drawn };
}
function drawView(
  ctx: CanvasRenderingContext2D,
  video: Source,
  { place, crop, opacity }: DrawnView,
  { shift, filter }: { shift: number; filter?: string },
) {
  const { x, y, width: dw, height: dh, radius } = place;
  if (dw < 1 || dh < 1) return;
  const r = { ...crop, dx: x + shift, dy: y, dw, dh };
  if (radius && radius >= 1) {
    drawCard(ctx, video, r, { radius, filter });
    return;
  }
  if (opacity === 1 && !filter) {
    drawRect(ctx, video, r);
    return;
  }
  ctx.save();
  ctx.globalAlpha = opacity;
  if (filter) ctx.filter = filter;
  drawRect(ctx, video, r);
  ctx.restore();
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
  const track = followedAt(project, time);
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
  // Beside a picture, views have less room before a change than after it.
  const settled: Project = beside
    ? { ...project, splitChange: "cut" }
    : project;
  let drawn: Drawn[] = [];
  if (shown && source)
    drawn = [
      drawVideo(ctx, shown, source, settled, moment, area, {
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
    const corner = beside ? smallOne(panels) : undefined;
    if (corner !== undefined && shown && source)
      drawSmall(ctx, shown, source, project, moment, frame, corner, filter);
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
  const captioned = placeCaptions(settled, cutaway, moment, frame);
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

/** Captions between two views stay there, and move along when that changes. */
function placeCaptions(
  project: Project,
  cutaway: ReturnType<typeof shownCutaway>,
  { aimed, range }: Moment,
  { width, height }: Size,
): Project {
  const positionIn = (settings: Project) =>
    captionSeam(settings, cutaway, aimed, width, height) ??
    project.captionPosition;
  const glide = glideAt(project, aimed, range);
  const now = positionIn(project);
  const captionPosition = glide
    ? mix(
        positionIn({ ...project, splitScenes: [glide.before] }),
        now,
        glide.share,
      )
    : now;
  return captionPosition === project.captionPosition
    ? project
    : { ...project, captionPosition };
}

/** The view in a corner, on top of a picture that has the place of the other. */
function drawSmall(
  ctx: CanvasRenderingContext2D,
  video: Source,
  source: Size,
  project: Project,
  { time, aimed, range, change }: Moment,
  { width, height }: Size,
  small: 0 | 1,
  filter?: string,
) {
  const { place, focus, zoom } = splitPlaces(project, aimed, width, height)[
    small
  ];
  const crop = zoomFrameRect(
    cropRect(project, source, place, focus, zoom),
    motionZoom(project, time, range) * change.zoom,
  );
  drawView(
    ctx,
    video,
    { place, crop, opacity: 1 },
    { shift: change.shift * width, filter },
  );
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
