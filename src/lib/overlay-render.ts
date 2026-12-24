import { shownText } from "./bleeps";
import { captionFontSpec } from "./caption-fonts";
import { captionDirection, wrapCaption, wrapEvenly } from "./caption-layout";
import { chapterStops } from "./chapters";
import { outputDuration, outputTimeAt, type ClipRange } from "./cuts";
import { CORNER_MARGIN } from "./framing";
import { ASPECTS, type Clip, type Corner, type Project } from "./types";

/** Where something was drawn, in canvas pixels, so the editor can grab it. */
export type OverlayBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};
/** From where to where something reaches, in percent of the frame's height. */
export type Span = [from: number, to: number];
/** Something around a place, moved if it would leave the frame. */
export function spanAround(place: number, size: number, margin: number): Span {
  const from = Math.max(
    margin,
    Math.min(place - size / 2, 100 - margin - size),
  );
  return [from, from + size];
}
export const HEADLINE_DEFAULTS = {
  style: "banner",
  position: 16,
  size: 6,
  seconds: 4,
} as const;
const HEADLINE_FADE = 0.28;
/** How far lines of a title are apart, in its letters. */
const HEADLINE_LINE = 1.42;
const INK = "#12180f";

/** Dark or white text, whichever reads better on this background. */
export function contrastInk(hex: string): string {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045
      ? value / 12.92
      : Math.pow((value + 0.055) / 1.055, 2.4);
  };
  const luminance =
    0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  // Equal contrast against white and near-black falls at about 0.18.
  return luminance > 0.18 ? INK : "#ffffff";
}

export function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function")
    ctx.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
  else ctx.rect(x, y, width, height);
}

/** 0–1 visibility of the title: in at the clip's start, out when it is done. */
export function headlineAlpha(
  project: Pick<Project, "headlineSeconds">,
  clip: ClipRange,
  time: number,
): number {
  // Half a millisecond of slack keeps a title on the clip's exact last frame.
  if (time < clip.start - 0.0005 || time > clip.end + 0.0005) return 0;
  const elapsed = outputTimeAt(clip, time);
  const seconds = project.headlineSeconds ?? HEADLINE_DEFAULTS.seconds;
  if (!seconds) return 1;
  const remaining = seconds - elapsed;
  // A title is part of the opening frame: it never fades in from nothing, so
  // the first frame also works as a cover.
  return Math.max(0, Math.min(1, remaining / HEADLINE_FADE));
}

/**
 * Where a title goes that would cover a name or a logo: just past them. They
 * are in the corners, and which lines reach into those depends on the frame.
 */
export function clearOfMarks(
  top: number,
  /** Half the width of each line, from top to bottom. */
  lines: number[],
  lineHeight: number,
  marks: readonly OverlayBox[],
  width: number,
  height: number,
): number {
  const gap = lineHeight * 0.15;
  const covered = (from: number, mark: OverlayBox) =>
    lines.findIndex(
      (reach, i) =>
        width / 2 - reach - gap < mark.x + mark.width &&
        width / 2 + reach + gap > mark.x &&
        from + lineHeight * i - gap < mark.y + mark.height &&
        from + lineHeight * (i + 1) + gap > mark.y,
    );
  let place = top;
  // Every step passes one line over one mark, so it ends.
  for (let step = 0; step < lines.length * marks.length; step++) {
    const mark = marks.find((entry) => covered(place, entry) >= 0);
    if (!mark) return place;
    const line = covered(place, mark);
    place =
      mark.y + mark.height / 2 < height / 2
        ? mark.y + mark.height + gap - lineHeight * line
        : mark.y - gap - lineHeight * (line + 1);
  }
  return place;
}

/** The place of a title with two lines. */
export const headlineSpan = ({
  aspect,
  headlinePosition = HEADLINE_DEFAULTS.position,
  headlineSize = HEADLINE_DEFAULTS.size,
}: Pick<Project, "aspect" | "headlinePosition" | "headlineSize">): Span =>
  spanAround(
    headlinePosition,
    headlineSize * ASPECTS[aspect] * HEADLINE_LINE * 2,
    3,
  );

export function drawHeadline(
  ctx: CanvasRenderingContext2D,
  project: Project,
  clip: ClipRange & Pick<Clip, "headline">,
  time: number,
  width: number,
  height: number,
  /** What is in the corners, and must not be covered. */
  marks: readonly OverlayBox[] = [],
): OverlayBox | undefined {
  const text = shownText(project, clip.headline?.trim() ?? "");
  if (!text) return;
  const alpha = headlineAlpha(project, clip, time);
  if (alpha <= 0) return;
  const style = project.headlineStyle ?? HEADLINE_DEFAULTS.style;
  let size = (width * (project.headlineSize ?? HEADLINE_DEFAULTS.size)) / 100;
  const font = (value: number) =>
    captionFontSpec(project.captionFont, value) ??
    `800 ${value}px Arial, sans-serif`;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = captionDirection(text);
  const layout = (wrap = wrapCaption) => {
    ctx.font = font(size);
    // Whoever writes it can decide where a row ends.
    return text
      .split("\n")
      .flatMap((row) =>
        wrap(row, width * 0.8, (part) => ctx.measureText(part).width),
      );
  };
  let lines = layout();
  while (
    lines.length * size * HEADLINE_LINE > height * 0.4 &&
    size > width * 0.02
  ) {
    size *= 0.92;
    lines = layout();
  }
  lines = layout(wrapEvenly);
  const lineHeight = size * HEADLINE_LINE;
  const block = lines.length * lineHeight;
  const center =
    (height * (project.headlinePosition ?? HEADLINE_DEFAULTS.position)) / 100;
  const reaches = lines.map(
    (line) => ctx.measureText(line.text).width / 2 + size * 0.42,
  );
  const top = clearOfMarks(
    Math.max(
      height * 0.03,
      Math.min(center - block / 2, height * 0.97 - block),
    ),
    reaches,
    lineHeight,
    marks,
    width,
    height,
  );
  const background = style === "accent" ? project.accent : "#ffffff";
  const middle = (index: number) => top + lineHeight * (index + 0.5);
  if (style !== "outline") {
    // Paint every box first so a tall glyph is never covered by the next line.
    ctx.fillStyle = background;
    for (let i = 0; i < lines.length; i++) {
      roundedRect(
        ctx,
        width / 2 - reaches[i],
        middle(i) - lineHeight / 2 - 0.5,
        reaches[i] * 2,
        lineHeight + 1,
        size * 0.26,
      );
      ctx.fill();
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (style === "outline") {
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#000000d9";
      ctx.lineWidth = size * 0.2;
      ctx.strokeText(lines[i].text, width / 2, middle(i));
      ctx.fillStyle = "#ffffff";
    } else ctx.fillStyle = contrastInk(background);
    ctx.fillText(lines[i].text, width / 2, middle(i));
  }
  ctx.restore();
  const boxWidth = Math.max(...reaches) * 2;
  return {
    x: (width - boxWidth) / 2,
    y: top,
    width: boxWidth,
    height: block,
  };
}

export function drawHandle(
  ctx: CanvasRenderingContext2D,
  project: Pick<Project, "handle" | "handlePosition">,
  width: number,
  height: number,
  /** A logo that has the outermost place in its corner. */
  logo?: { corner: Corner; height: number },
): OverlayBox | undefined {
  const text = project.handle?.trim();
  if (!text) return;
  const position: Corner = project.handlePosition ?? "top-left";
  const [vertical, horizontal] = position.split("-");
  const size = Math.min(width, height) * 0.04;
  const margin = Math.min(width, height) * CORNER_MARGIN;
  const inset =
    margin + (logo?.corner === position ? logo.height + margin * 0.4 : 0);
  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.direction = "ltr";
  ctx.textAlign = horizontal === "left" ? "left" : "right";
  ctx.textBaseline = vertical === "top" ? "top" : "bottom";
  ctx.font = `700 ${size}px Arial, sans-serif`;
  const x = horizontal === "left" ? margin : width - margin;
  const y = vertical === "top" ? inset : height - inset;
  const limit = width - margin * 2;
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#00000080";
  ctx.lineWidth = size * 0.16;
  ctx.strokeText(text, x, y, limit);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x, y, limit);
  const length = Math.min(limit, ctx.measureText(text).width);
  ctx.restore();
  return {
    x: horizontal === "left" ? x : x - length,
    y: vertical === "top" ? y : y - size,
    width: length,
    height: size,
  };
}

/** How much of the finished clip has played, 0 to 1. */
export function clipProgress(clip: ClipRange, time: number): number {
  const total = outputDuration(clip);
  if (total <= 0) return 0;
  return Math.max(0, Math.min(1, outputTimeAt(clip, time) / total));
}

/** The bar has a gap in front of every chapter, if there is room for that. */
export function drawProgressBar(
  ctx: CanvasRenderingContext2D,
  project: Pick<Project, "progressBar" | "accent" | "chapters" | "duration">,
  clip: ClipRange,
  time: number,
  width: number,
  height: number,
) {
  if (!project.progressBar || project.progressBar === "none") return;
  const thickness = Math.max(2, Math.round(Math.min(width, height) * 0.0125));
  const y = project.progressBar === "top" ? 0 : height - thickness;
  const gap = Math.max(2, Math.round(thickness / 3));
  const begins = [0];
  for (const stop of chapterStops(project, clip)) {
    const x = Math.round(stop * width);
    if (x - begins[begins.length - 1] > gap * 3 && width - x > gap * 2)
      begins.push(x);
  }
  const played = width * clipProgress(clip, time);
  for (const [index, x] of begins.entries()) {
    const next = begins[index + 1];
    const end = next === undefined ? width : next - gap;
    ctx.fillStyle = "#00000066";
    ctx.fillRect(x, y, end - x, thickness);
    if (played <= x) continue;
    ctx.fillStyle = project.accent;
    ctx.fillRect(x, y, Math.min(played, end) - x, thickness);
  }
}

export function drawVignette(
  ctx: CanvasRenderingContext2D,
  strength: number | undefined,
  width: number,
  height: number,
) {
  if (!strength) return;
  const radius = Math.hypot(width, height) / 2;
  const gradient = ctx.createRadialGradient(
    width / 2,
    height / 2,
    radius * 0.42,
    width / 2,
    height / 2,
    radius,
  );
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(0,0,0,${Math.min(1, strength / 100) * 0.85})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}
