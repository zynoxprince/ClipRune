import {
  wrapCaption,
  captionDirection,
  type CaptionLine,
} from "./caption-layout";
import { captionFontSpec } from "./caption-fonts";
import { activeWordIndex, captionGroup, captionWords } from "./caption-words";
import { speedOf } from "./cuts";
import { isKeyword } from "./emphasis";
import {
  contrastInk,
  roundedRect,
  spanAround,
  type OverlayBox,
  type Span,
} from "./overlay-render";
import { activeCue } from "./transcript";
import { ASPECTS, type Clip, type Cue, type Project } from "./types";

export const EMOJI_FONT =
  '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const IMPACT_FONT =
  'Impact, "Arial Black", Haettenschweiler, Arial, sans-serif';

function fontFor(
  project: Pick<Project, "captionStyle" | "captionFont">,
  size: number,
) {
  const chosen = captionFontSpec(project.captionFont, size);
  const style = project.captionStyle;
  if (chosen) return style === "serif" ? `italic ${chosen}` : chosen;
  if (style === "serif") return `italic 600 ${size}px Georgia, sans-serif`;
  if (style === "impact" || style === "wordpop")
    return `900 ${size}px ${IMPACT_FONT}`;
  return `800 ${size}px Arial, sans-serif`;
}
/** How far lines are apart, in letters. */
const LINE = 1.25;
/** Styles that are louder than their text size says. */
const LOUDER: Partial<Record<Project["captionStyle"], number>> = {
  impact: 1.12,
  // One word at a time.
  wordpop: 1.55,
};
/** The place of captions with two lines, or of one loud word. */
export function captionSpan({
  aspect,
  captionPosition,
  captionStyle,
  fontSize,
}: Pick<Project, "aspect" | "captionPosition" | "captionStyle" | "fontSize">):
  Span | undefined {
  if (captionStyle === "none") return;
  const letters = fontSize * ASPECTS[aspect] * (LOUDER[captionStyle] ?? 1);
  const lines = captionStyle === "wordpop" ? 1 : 2;
  return spanAround(captionPosition, letters * LINE * lines, 4);
}

const easeOutBack = (t: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

/** Entrance transform while a caption is arriving, or null once it has. */
export function captionEntrance(
  animation: Project["captionAnimation"],
  elapsed: number,
): { alpha: number; scale: number; rise: number } | null {
  if (!animation || animation === "none") return null;
  const progress = Math.max(0, elapsed) / (animation === "pop" ? 0.2 : 0.24);
  if (progress >= 1) return null;
  if (animation === "pop")
    return {
      alpha: Math.min(1, progress * 2.5),
      scale: 0.72 + 0.28 * easeOutBack(progress),
      rise: 0,
    };
  const settled = 1 - Math.pow(1 - progress, 3);
  return {
    alpha: progress,
    scale: 1,
    rise: animation === "rise" ? (1 - settled) * 0.7 : 0,
  };
}

function applyCase(text: string, project: Project) {
  const style = project.captionStyle;
  const casing = project.captionCase ?? "auto";
  if (casing === "lower") return text.toLowerCase();
  if (
    casing === "upper" ||
    (casing === "auto" && (style === "impact" || style === "wordpop"))
  )
    return text.toUpperCase();
  return text;
}

function drawEmoji(
  ctx: CanvasRenderingContext2D,
  project: Project,
  cue: Cue,
  /** Seconds that the caption has been there in the finished clip. */
  elapsed: number,
  width: number,
  centerY: number,
  size: number,
) {
  if (!project.captionEmoji || !cue.emoji) return;
  const progress = Math.min(1, Math.max(0, elapsed / 0.28));
  const scale = 0.4 + 0.6 * easeOutBack(progress);
  ctx.save();
  ctx.translate(width / 2, centerY);
  ctx.scale(scale, scale);
  ctx.direction = "ltr";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${size * 1.9}px ${EMOJI_FONT}`;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(cue.emoji, 0, 0);
  ctx.restore();
}

/**
 * Draw the active caption (and its emoji) for `time` over a rendered frame.
 * With a clip, words its cuts removed from the audio are left out of the text.
 * Returns where the text was drawn, or undefined when nothing was.
 */
export function drawCaption(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
  width: number,
  height: number,
  clip?: Pick<Clip, "cuts" | "speed">,
): OverlayBox | undefined {
  const cue = activeCue(project.cues, time);
  if (!cue || project.captionStyle === "none") return;
  // Things move as fast as ever, however fast the clip plays.
  const speed = clip ? speedOf(clip) : 1;
  const since = (start: number) => (time - start) / speed;
  const style = project.captionStyle;
  const words = captionWords(project, cue, clip?.cuts);
  if (!words.tokens.length) return;
  const spoken = activeWordIndex(time, cue, words.tokens.length, words.timings);
  const group = captionGroup(words, cue, spoken, project.captionWordLimit);
  const { tokens } = group;
  const active = spoken - group.from;
  let size = ((width * project.fontSize) / 100) * (LOUDER[style] ?? 1);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const outline = (project.captionOutline ?? 100) / 100;
  const textColor = project.captionColor ?? "#ffffff";
  const keywordOn =
    !!project.captionKeywords && style !== "karaoke" && style !== "highlight";
  const isKey = (index: number) => keywordOn && isKeyword(cue, tokens[index]);
  const keyColor = style === "pop" ? textColor : project.accent;
  const direction = captionDirection(cue.text);

  if (style === "wordpop") {
    // One word at a time, big, with a quick pop as each word lands.
    const raw = tokens[active] ?? "";
    const text = applyCase(raw.replace(/[.,;:!?…]+$/u, "") || raw, project);
    ctx.direction = direction;
    ctx.font = fontFor(project, size);
    while (ctx.measureText(text).width > width * 0.9 && size > width * 0.03) {
      size *= 0.9;
      ctx.font = fontFor(project, size);
    }
    const count = words.tokens.length;
    const wordStart = words.timings
      ? words.timings[spoken][0]
      : cue.start + ((cue.end - cue.start) * spoken) / count;
    const pop = 1 + 0.3 * Math.max(0, 1 - Math.max(0, since(wordStart)) / 0.16);
    const half = size * 0.62;
    const y = Math.max(
      height * 0.04 + half,
      Math.min((height * project.captionPosition) / 100, height * 0.96 - half),
    );
    ctx.save();
    ctx.translate(width / 2, y);
    ctx.scale(pop, pop);
    if (outline > 0) {
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#000000cc";
      ctx.lineWidth = size * 0.2 * outline;
      ctx.strokeText(text, 0, 0);
    }
    ctx.fillStyle = isKey(active) ? project.accent : textColor;
    ctx.fillText(text, 0, 0);
    ctx.restore();
    const measured = ctx.measureText(text).width;
    drawEmoji(
      ctx,
      project,
      cue,
      since(cue.start),
      width,
      y - size * 1.25,
      size * 0.7,
    );
    return {
      x: (width - measured) / 2,
      y: y - half,
      width: measured,
      height: half * 2,
    };
  }

  const impact = style === "impact";
  const shown = applyCase(tokens.join(" "), project);
  ctx.font = fontFor(project, size);
  ctx.direction = direction;
  const wrap = () =>
    wrapCaption(shown, width * 0.85, (text) => ctx.measureText(text).width);
  let lines = wrap();
  // Fit unusually long imported captions and keep their block inside the frame.
  while (lines.length * size * LINE > height * 0.75 && size > width * 0.015) {
    size *= 0.9;
    ctx.font = fontFor(project, size);
    lines = wrap();
  }
  const lineHeight = size * LINE;
  const blockHeight = lines.length * lineHeight;
  const top = Math.max(
    height * 0.04,
    Math.min(
      (height * project.captionPosition) / 100 - blockHeight / 2,
      height * 0.96 - blockHeight,
    ),
  );
  const startY = top + lineHeight / 2;
  const entrance = captionEntrance(
    project.captionAnimation,
    since(group.start),
  );
  if (entrance) {
    const middle = top + blockHeight / 2;
    ctx.save();
    ctx.globalAlpha = entrance.alpha;
    ctx.translate(width / 2, middle + entrance.rise * lineHeight);
    ctx.scale(entrance.scale, entrance.scale);
    ctx.translate(-width / 2, -middle);
  }
  /** Horizontal extent of some words of a line, in reading direction. */
  const wordBox = (
    line: CaptionLine,
    measured: number,
    first: number,
    count: number,
  ) => {
    const before = line.words
      .slice(0, first)
      .map((word) => word.text)
      .join(" ");
    const prefix = before ? ctx.measureText(before + " ").width : 0;
    const boxWidth = ctx.measureText(
      line.words
        .slice(first, first + count)
        .map((word) => word.text)
        .join(" "),
    ).width;
    const x =
      direction === "rtl"
        ? (width + measured) / 2 - prefix - boxWidth
        : (width - measured) / 2 + prefix;
    return { x, width: boxWidth };
  };
  // Paint one word of a line over the base text, clipped to its own box.
  const paintWord = (
    line: CaptionLine,
    lineWordIndex: number,
    y: number,
    measured: number,
    color: string,
  ) => {
    const box = wordBox(line, measured, lineWordIndex, 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      box.x - size * 0.04,
      y - lineHeight / 2,
      box.width + size * 0.08,
      lineHeight,
    );
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillText(line.text, width / 2, y);
    ctx.restore();
  };
  let widest = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const text = line.text,
      y = startY + i * lineHeight;
    const measured = ctx.measureText(text).width;
    widest = Math.max(widest, measured);
    let revealed = false;
    if (style === "typewriter") {
      const heard = line.words.filter((word) => word.index <= active).length;
      if (!heard) continue;
      if (heard < line.words.length) {
        // Later words keep their place, so the line does not shift as it types.
        const box = wordBox(line, measured, 0, heard);
        ctx.save();
        revealed = true;
        ctx.beginPath();
        const slack = size * 0.12;
        ctx.rect(
          direction === "rtl" ? box.x - slack : box.x - size,
          y - lineHeight,
          box.width + size + slack,
          lineHeight * 2,
        );
        ctx.clip();
      }
    }
    if (style === "boxed") {
      ctx.fillStyle = "#101510e8";
      ctx.fillRect(
        (width - measured) / 2 - size * 0.3,
        y - lineHeight * 0.5,
        measured + size * 0.6,
        lineHeight,
      );
    }
    if (style === "glow") {
      ctx.save();
      ctx.shadowColor = project.accent;
      ctx.fillStyle = project.accent;
      for (const blur of [0.9, 0.45, 0.2]) {
        ctx.shadowBlur = size * blur;
        ctx.fillText(text, width / 2, y);
      }
      ctx.restore();
    } else if (outline > 0) {
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#000000bb";
      ctx.lineWidth = size * (impact ? 0.2 : 0.12) * outline;
      ctx.strokeText(text, width / 2, y);
    }
    ctx.fillStyle = style === "pop" ? project.accent : textColor;
    ctx.fillText(text, width / 2, y);
    // Shape the full line once so cursive scripts and bidi text keep their order.
    line.words.forEach((word, position) => {
      if (style === "karaoke") {
        if (word.index === active)
          paintWord(line, position, y, measured, project.accent);
      } else if (style === "highlight") {
        if (word.index !== active) return;
        const box = wordBox(line, measured, position, 1);
        const pad = size * 0.16;
        ctx.save();
        roundedRect(
          ctx,
          box.x - pad,
          y - lineHeight * 0.49,
          box.width + pad * 2,
          lineHeight * 0.98,
          size * 0.22,
        );
        ctx.fillStyle = project.accent;
        ctx.fill();
        ctx.clip();
        ctx.fillStyle = contrastInk(project.accent);
        ctx.fillText(text, width / 2, y);
        ctx.restore();
      } else if (isKey(word.index))
        paintWord(line, position, y, measured, keyColor);
    });
    if (revealed) ctx.restore();
  }
  if (entrance) ctx.restore();
  drawEmoji(
    ctx,
    project,
    cue,
    since(cue.start),
    width,
    top - size * 0.95,
    size,
  );
  return {
    x: (width - widest) / 2,
    y: top,
    width: widest,
    height: blockHeight,
  };
}
