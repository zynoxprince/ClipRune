import { ASPECTS, type Clip, type Project, type TextOverlay } from "./types";
import { artworkOf, behindArtwork } from "./artwork";
import { brollAlpha } from "./broll";
import { zoomFrameRect, type FrameRect } from "./framing";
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
  type Films,
} from "./broll-render";
import { drawCaption } from "./caption-render";
import { clipIn, shownLanguage } from "./clip-languages";
import { focusTime } from "./crop-motion";
import type { Cutout } from "./cutout-protocol";
import {
  drawBehindPeople,
  stagingOf,
  type Layer,
  type Staging,
} from "./cutout-render";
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
import { frameBackground, textColumn } from "./picture-area";
import { shownSince } from "./picture-time";
import { cropRect } from "./pictures";
import { drawingAt, glideAt, mix, type DrawnView } from "./scene-motion";
import { smallOne } from "./split-panels";
import { followedAt, isShared, panelsAt, splitPlaces } from "./split-view";
import { drawTexts, textsAt, type DrawnText } from "./text-render";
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
  /** Views of the video in it, the topmost last. */
  layers?: Layer[];
};
/** In shares of a card's short side. */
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

/** The video in an area of this size: one view of it, or two, or on their way. */
function drawVideo(
  ctx: CanvasRenderingContext2D,
  video: Source,
  source: Size,
  project: Project,
  { time, aimed, range, change }: Moment,
  { width, height }: Size,
  {
    half,
    steps,
    filter,
    staging,
  }: {
    /** A picture has the other half of the frame. */
    half: boolean;
    /** The look of what is drawn around a video that is shown as a whole. */
    steps: ReturnType<typeof lookSteps>;
    filter?: string;
    staging?: Staging;
  },
): Drawn {
  const { frameMode, audioOnly } = project;
  const motion = motionZoom(project, time, range);
  const { views, behind } = drawingAt(
    project,
    source,
    aimed,
    { width, height, half },
    range,
    { motion: motion * change.zoom, whole: change.zoom },
  );
  const shift = change.shift * width;
  const [{ place }] = views;
  const alone = views.length === 1;
  // With views that come and go, everything gets its look at the end.
  const own = alone || filter ? steps : [];
  const blurred = !!behind.length && frameBackground(project) === "blur";
  for (const { crop, opacity } of blurred ? behind : []) {
    if (opacity < 1) {
      ctx.save();
      ctx.globalAlpha = opacity;
    }
    if (audioOnly)
      drawStillBackdrop(ctx, behindArtwork(video), crop, width, height, own);
    else {
      // Nothing of it is sharp, so it can be put together in a small size.
      const scale = Math.min(1, BACKDROP_SIDE / Math.max(width, height));
      const staged = staging?.(crop, {
        width: width * scale,
        height: height * scale,
      });
      const back = staged ? { ...crop, ...allOf(staged) } : crop;
      drawBlurredBackdrop(ctx, staged ?? video, back, width, height, own);
    }
    if (opacity < 1) ctx.restore();
  }
  const card = frameMode === "card" && !half;
  for (const view of views)
    drawView(ctx, video, view, {
      ...{ shift, filter, staging },
      steps: card ? steps : [],
    });
  const area = { x: 0, y: 0, width, height };
  const drawn = alone
    ? { ...place, x: place.x + shift }
    : { ...area, x: shift };
  return {
    picture: blurred ? area : drawn,
    // Cards are in their final colors already.
    ...(!card && { ungraded: alone || !blurred ? drawn : area }),
    layers: views.map((view) => shifted(view, shift)),
  };
}
/** Enough for something this soft, whatever size the frame has. */
const BACKDROP_SIDE = 480;
const allOf = ({ width, height }: Size) => ({
  ...{ sx: 0, sy: 0 },
  ...{ sw: width, sh: height },
});
/** A view while everything moves to the side. */
const shifted = (
  { place, crop, opacity }: DrawnView,
  shift: number,
): Layer => ({ place: { ...place, x: place.x + shift }, crop, opacity });

function drawView(
  ctx: CanvasRenderingContext2D,
  video: Source,
  { place, crop, opacity }: DrawnView,
  {
    shift,
    filter,
    steps,
    staging,
  }: {
    shift: number;
    filter?: string;
    /** Absent if a card gets its look later, with everything around it. */
    steps?: ReturnType<typeof lookSteps>;
    /** Changes what is behind people. */
    staging?: Staging;
  },
) {
  const { x, y, width: dw, height: dh, radius } = place;
  if (dw < 1 || dh < 1) return;
  const staged = staging?.(crop, place);
  const picture = staged ?? video;
  const r = {
    ...(staged ? allOf(staged) : crop),
    ...{ dx: x + shift, dy: y, dw, dh },
  };
  if (radius && radius >= 1) {
    drawCard(ctx, picture, r, { radius, steps, filter });
    return;
  }
  if (opacity === 1 && !filter) {
    drawRect(ctx, picture, r);
    return;
  }
  ctx.save();
  ctx.globalAlpha = opacity;
  if (filter) ctx.filter = filter;
  drawRect(ctx, picture, r);
  ctx.restore();
}

let cardCanvas: HTMLCanvasElement | undefined;
/** The video with round corners and a shadow, in its final colors. */
function drawCard(
  ctx: CanvasRenderingContext2D,
  video: Source,
  r: FrameRect,
  {
    radius,
    steps = [],
    filter,
  }: {
    radius: number;
    steps?: ReturnType<typeof lookSteps>;
    filter?: string;
  },
) {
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
  {
    pictureTime,
    films,
    cutout,
  }: {
    /** When the picture of a source that is not a video element began. */
    pictureTime?: number;
    /** Videos among the cutaways, as they are right now. */
    films?: Films;
    /** Who is in this very picture. Without it, everything stays as it is. */
    cutout?: Cutout;
  } = {},
): FrameTexts {
  ctx.direction = "ltr";
  ctx.fillStyle = project.backgroundColor ?? "#111817";
  ctx.fillRect(0, 0, width, height);
  const range = clip ?? sourceRange(project);
  const change = changeAt(project.transition, range, time, project.parts);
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
  const cutaway = shownCutaway(project, time, films);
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
  const staging =
    shown && source
      ? stagingOf(project, { video: shown, source, cutout })
      : undefined;
  let drawn: Drawn[] = [];
  if (shown && source)
    drawn = [
      drawVideo(ctx, shown, source, settled, moment, area, {
        half: !!half,
        // Under a picture that fades, all of it gets its look at the end.
        steps: cutaway && !half && !filter ? [] : steps,
        filter,
        staging,
      }),
    ];
  else if (project.demo) drawn = [drawDemo(ctx, project, moment, area)];
  if (half) {
    ctx.restore();
    const move = <Box extends OverlayBox>(box: Box): Box => ({
      ...box,
      x: box.x + half.x,
      y: box.y + half.y,
    });
    drawn = drawn.map(({ picture, ungraded, layers }) => ({
      picture: move(picture),
      ungraded: ungraded && move(ungraded),
      layers: layers?.map((layer) => ({ ...layer, place: move(layer.place) })),
    }));
  }
  const layers = drawn.flatMap(({ layers = [] }) => layers);
  if (filter && !source && project.demo) {
    ctx.save();
    ctx.filter = filter;
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.restore();
  }
  if (cutaway) {
    const place = cutawayArea(project, cutaway, aimed, width, height);
    drawCutaway(ctx, cutaway, time, width, height, place, filter);
    layers.push({
      place,
      opacity: beside ? 1 : brollAlpha(cutaway.item, time),
    });
    const corner = beside ? smallOne(panels) : undefined;
    if (corner !== undefined && shown && source)
      layers.push(
        drawSmall(ctx, shown, source, project, moment, frame, corner, {
          ...{ filter, staging },
        }),
      );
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
  const written = clip && clipIn(clip, shownLanguage(project));
  const write = (texts: TextOverlay[] = []) =>
    drawTexts(ctx, project, texts, range, time, width, height);
  const below = written?.texts?.filter(({ behind }) => behind);
  const textsBelow = textsAt(below, range, time).length
    ? drawBehindPeople(
        ctx,
        () => write(below),
        { source, cutout },
        layers,
        frame,
      )
    : [];
  const logo = drawLogo(ctx, project, width, height);
  const handle = drawHandle(ctx, project, width, height, logo);
  const small = cornerPanel(project, panels, aimed, cutaway);
  const marks = [logo, handle, small].filter((mark) => mark !== undefined);
  drawProgressBar(ctx, project, range, time, width, height);
  const wave = drawWave(ctx, project, range, time, width, height);
  const column = textColumn(project, width, height);
  const headline =
    written &&
    inColumn(ctx, project, column, width, (words) =>
      drawHeadline(
        ctx,
        words,
        written,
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
  const texts = write(written?.texts?.filter(({ behind }) => !behind));
  return { headline, caption, wave, texts: [...textsBelow, ...texts] };
}

/**
 * Captions between two views stay there, and move along when a split screen
 * shows something else.
 */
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
  options: { filter?: string; staging?: Staging },
): Layer {
  const { place, focus, zoom } = splitPlaces(project, aimed, width, height)[
    small
  ];
  const crop = zoomFrameRect(
    cropRect(project, source, place, focus, zoom),
    motionZoom(project, time, range) * change.zoom,
  );
  const view = { place, crop, opacity: 1 };
  const shift = change.shift * width;
  drawView(ctx, video, view, { ...options, shift });
  return shifted(view, shift);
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
