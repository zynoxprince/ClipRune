import { ASPECTS, type Clip, type Project } from "./types";
import {
  frameRect,
  SPLIT_FOCUS,
  splitPanels,
  zoomFrameRect,
  type FrameRect,
} from "./framing";
import { drawBroll } from "./broll-render";
import { drawCaption } from "./caption-render";
import { cropFocusAtTime } from "./crop-motion";
import {
  applyLookToPixels,
  lookFilter,
  lookSteps,
  lookTints,
  supportsCanvasFilter,
  type LookStep,
} from "./looks";
import { motionZoom } from "./motion";
import {
  drawHandle,
  drawHeadline,
  drawProgressBar,
  drawVignette,
  type OverlayBox,
} from "./overlay-render";
import { changeAt } from "./transitions";
export function outputSize(project: Project, height = 1280) {
  const ratio = ASPECTS[project.aspect];
  return { width: Math.round((height * ratio) / 2) * 2, height };
}
type Source = HTMLVideoElement | HTMLCanvasElement;

function drawRect(ctx: CanvasRenderingContext2D, source: Source, r: FrameRect) {
  ctx.drawImage(source, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
}

let blurCanvas: HTMLCanvasElement | undefined;
/** Fill the frame with a soft, darkened copy of the source. */
function drawBlurredBackdrop(
  ctx: CanvasRenderingContext2D,
  source: Source,
  back: FrameRect,
  width: number,
  height: number,
  steps: readonly LookStep[],
) {
  const bleed = Math.max(width, height) * 0.035;
  const target = [
    -bleed,
    -bleed,
    width + bleed * 2,
    height + bleed * 2,
  ] as const;
  if (supportsCanvasFilter(ctx)) {
    ctx.save();
    ctx.filter = steps.length
      ? `${lookFilter(steps)} blur(${bleed / 2}px)`
      : `blur(${bleed / 2}px)`;
    ctx.drawImage(source, back.sx, back.sy, back.sw, back.sh, ...target);
    ctx.restore();
  } else {
    // Without canvas filters, shrinking to a few pixels and scaling back up
    // smoothly gives the same soft backdrop.
    blurCanvas ??= document.createElement("canvas");
    blurCanvas.width = Math.max(8, Math.round((width / height) * 40));
    blurCanvas.height = 40;
    const small = blurCanvas.getContext("2d", { willReadFrequently: true });
    if (small) {
      small.imageSmoothingQuality = "high";
      small.drawImage(
        source,
        back.sx,
        back.sy,
        back.sw,
        back.sh,
        0,
        0,
        blurCanvas.width,
        blurCanvas.height,
      );
      if (steps.length)
        gradeRegion(small, steps, { x: 0, y: 0, ...sizeOf(blurCanvas) });
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(blurCanvas, ...target);
      ctx.restore();
    }
  }
  ctx.fillStyle = "#00000044";
  ctx.fillRect(0, 0, width, height);
}

function drawDemoArt(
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

const sizeOf = ({ width, height }: { width: number; height: number }) => ({
  width,
  height,
});
/** Color a finished region without per-draw filters. */
function gradeRegion(
  ctx: CanvasRenderingContext2D,
  steps: readonly LookStep[],
  region: OverlayBox,
) {
  const x = Math.max(0, Math.floor(region.x)),
    y = Math.max(0, Math.floor(region.y));
  // A picture that slides in is partly outside.
  const width =
      Math.min(ctx.canvas.width, Math.ceil(region.x + region.width)) - x,
    height =
      Math.min(ctx.canvas.height, Math.ceil(region.y + region.height)) - y;
  if (width <= 0 || height <= 0) return;
  const pixels = ctx.getImageData(x, y, width, height);
  applyLookToPixels(pixels.data, steps);
  ctx.putImageData(pixels, x, y);
}

let wholeSource = { start: 0, end: 0 };
/** Stand-in range when no clip is selected, stable between frames. */
function sourceRange(project: Project) {
  if (wholeSource.end !== project.duration)
    wholeSource = { start: 0, end: project.duration };
  return wholeSource;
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
): { headline?: OverlayBox; caption?: OverlayBox } {
  ctx.direction = "ltr";
  ctx.fillStyle = project.backgroundColor ?? "#111817";
  ctx.fillRect(0, 0, width, height);
  const range = clip ?? sourceRange(project);
  const change = changeAt(project.transition, range, time);
  const shift = change.shift * width;
  const steps = lookSteps(project);
  const filter = lookFilter(steps);
  const graded = steps.length > 0;
  const frame = { x: 0, y: 0, width, height };
  // Filtering each picture as it is drawn is cheapest. Browsers without canvas
  // filters color the finished picture area instead.
  const native = graded && supportsCanvasFilter(ctx);
  let picture: OverlayBox | undefined;
  let ungraded: OverlayBox | undefined;
  const sourceReady =
    video && (!("readyState" in video) || video.readyState >= 2);
  const sourceWidth =
    video && ("videoWidth" in video ? video.videoWidth : video.width);
  const sourceHeight =
    video && ("videoHeight" in video ? video.videoHeight : video.height);
  if (sourceReady && video && sourceWidth && sourceHeight) {
    const mode = project.frameMode ?? "fill";
    if (mode === "fit" && project.frameBackground === "blur") {
      const back = frameRect(sourceWidth, sourceHeight, width, height, "fill");
      drawBlurredBackdrop(ctx, video, back, width, height, steps);
      picture = frame;
    }
    if (native) {
      ctx.save();
      ctx.filter = filter;
    }
    const zoom = (project.cropZoom ?? 100) / 100;
    const motion =
      (mode === "fit" ? 1 : motionZoom(project, time, range)) * change.zoom;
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
            sourceWidth,
            sourceHeight,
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
      picture = ungraded = { ...frame, x: shift };
    } else {
      const focus = cropFocusAtTime(project, time);
      const r = zoomFrameRect(
        frameRect(
          sourceWidth,
          sourceHeight,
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
      ungraded = { x: r.dx, y: r.dy, width: r.dw, height: r.dh };
      picture ??= ungraded;
    }
    if (native) ctx.restore();
  } else if (project.demo) {
    const motion = motionZoom(project, time, range) * change.zoom;
    if (motion > 1 || shift) {
      ctx.save();
      ctx.translate(width / 2 + shift, height / 2);
      ctx.scale(motion, motion);
      ctx.translate(-width / 2, -height / 2);
    }
    drawDemoArt(ctx, time, width, height);
    if (motion > 1 || shift) ctx.restore();
    picture = ungraded = frame;
    if (native) {
      ctx.save();
      ctx.filter = filter;
      ctx.drawImage(ctx.canvas, 0, 0);
      ctx.restore();
    }
  }
  if (drawBroll(ctx, project, time, width, height, native ? filter : undefined))
    picture = ungraded = frame;
  if (picture) {
    if (graded && !native && ungraded) gradeRegion(ctx, steps, ungraded);
    for (const tint of lookTints(project)) {
      ctx.save();
      ctx.globalCompositeOperation = tint.mode;
      ctx.globalAlpha = tint.alpha;
      ctx.fillStyle = tint.color;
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
  drawHandle(ctx, project, width, height);
  drawProgressBar(ctx, project, range, time, width, height);
  const headline =
    clip && drawHeadline(ctx, project, clip, time, width, height);
  const caption = drawCaption(ctx, project, time, width, height, clip);
  return { headline, caption };
}
