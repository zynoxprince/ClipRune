import { wrapCaption, captionDirection } from "./caption-layout";
import { isKeyword } from "./emphasis";
import { activeCue } from "./transcript";
import type { Cue, Project } from "./types";

const EMOJI_FONT =
  '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const IMPACT_FONT =
  'Impact, "Arial Black", Haettenschweiler, Arial, sans-serif';
const WORD_SLACK = 0.08;

/**
 * Exact per-word seconds when the speech model's words still line up with this
 * caption (same count, in order). Edited captions fall back to estimates.
 */
export function wordTimes(
  project: Pick<Project, "words">,
  cue: Pick<Cue, "start" | "end">,
  count: number,
): Array<[number, number]> | null {
  const words = project.words;
  if (!words?.length || count < 1) return null;
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start < cue.start - WORD_SLACK) lo = mid + 1;
    else hi = mid;
  }
  const found: Array<[number, number]> = [];
  for (
    let i = lo;
    i < words.length && words[i].start < cue.end + WORD_SLACK;
    i++
  )
    found.push([words[i].start, words[i].end]);
  return found.length === count ? found : null;
}

export function activeWordIndex(
  time: number,
  cue: Pick<Cue, "start" | "end">,
  count: number,
  timings: Array<[number, number]> | null,
): number {
  if (timings) {
    let index = 0;
    for (let i = 0; i < timings.length; i++)
      if (timings[i][0] <= time + 0.01) index = i;
    return index;
  }
  return Math.max(
    0,
    Math.min(
      count - 1,
      Math.floor(((time - cue.start) / (cue.end - cue.start)) * count),
    ),
  );
}

function fontFor(style: Project["captionStyle"], size: number) {
  if (style === "serif") return `italic 600 ${size}px Georgia, sans-serif`;
  if (style === "impact" || style === "wordpop")
    return `900 ${size}px ${IMPACT_FONT}`;
  return `800 ${size}px Arial, sans-serif`;
}
const easeOutBack = (t: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

function drawEmoji(
  ctx: CanvasRenderingContext2D,
  project: Project,
  cue: Cue,
  time: number,
  width: number,
  centerY: number,
  size: number,
) {
  if (!project.captionEmoji || !cue.emoji) return;
  const progress = Math.min(1, Math.max(0, (time - cue.start) / 0.28));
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

/** Draw the active caption (and its emoji) for `time` over a rendered frame. */
export function drawCaption(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
  width: number,
  height: number,
) {
  const cue = activeCue(project.cues, time);
  if (!cue || project.captionStyle === "none") return;
  const style = project.captionStyle;
  let size = (width * project.fontSize) / 100;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tokens = cue.text.trim().split(/\s+/);
  const timings = wordTimes(project, cue, tokens.length);
  const active = activeWordIndex(time, cue, tokens.length, timings);
  const keywordOn = !!project.captionKeywords && style !== "karaoke";
  const isKey = (index: number) => keywordOn && isKeyword(cue, tokens[index]);
  const keyColor = style === "pop" ? "#ffffff" : project.accent;

  if (style === "wordpop") {
    // One word at a time, big, with a quick pop as each word lands.
    size *= 1.55;
    const raw = tokens[active] ?? "";
    const text = (raw.replace(/[.,;:!?…]+$/u, "") || raw).toUpperCase();
    ctx.direction = captionDirection(cue.text);
    ctx.font = fontFor(style, size);
    while (ctx.measureText(text).width > width * 0.9 && size > width * 0.03) {
      size *= 0.9;
      ctx.font = fontFor(style, size);
    }
    const wordStart = timings
      ? timings[active][0]
      : cue.start + ((cue.end - cue.start) * active) / tokens.length;
    const pop = 1 + 0.3 * Math.max(0, 1 - Math.max(0, time - wordStart) / 0.16);
    const y = (height * project.captionPosition) / 100;
    ctx.save();
    ctx.translate(width / 2, y);
    ctx.scale(pop, pop);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000000cc";
    ctx.lineWidth = size * 0.2;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = isKey(active) ? project.accent : "#ffffff";
    ctx.fillText(text, 0, 0);
    ctx.restore();
    drawEmoji(ctx, project, cue, time, width, y - size * 1.25, size * 0.7);
    return;
  }

  const impact = style === "impact";
  if (impact) size *= 1.12;
  const shown = impact ? cue.text.toUpperCase() : cue.text;
  ctx.font = fontFor(style, size);
  const direction = captionDirection(cue.text);
  ctx.direction = direction;
  let lines = wrapCaption(
    shown,
    width * 0.85,
    (text) => ctx.measureText(text).width,
  );
  // Fit unusually long imported captions and keep their block inside the frame.
  while (lines.length * size * 1.25 > height * 0.75 && size > width * 0.015) {
    size *= 0.9;
    ctx.font = fontFor(style, size);
    lines = wrapCaption(
      shown,
      width * 0.85,
      (text) => ctx.measureText(text).width,
    );
  }
  const lineHeight = size * 1.25;
  const blockHeight = lines.length * lineHeight;
  const top = Math.max(
    height * 0.04,
    Math.min(
      (height * project.captionPosition) / 100 - blockHeight / 2,
      height * 0.96 - blockHeight,
    ),
  );
  const startY = top + lineHeight / 2;
  // Paint one word of a line over the base text, clipped to its own box.
  const paintWord = (
    line: (typeof lines)[number],
    lineWordIndex: number,
    y: number,
    measured: number,
    color: string,
  ) => {
    const before = line.words
      .slice(0, lineWordIndex)
      .map((word) => word.text)
      .join(" ");
    const prefix = before ? ctx.measureText(before + " ").width : 0;
    const wordWidth = ctx.measureText(line.words[lineWordIndex].text).width;
    const x =
      direction === "rtl"
        ? (width + measured) / 2 - prefix - wordWidth
        : (width - measured) / 2 + prefix;
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      x - size * 0.04,
      y - lineHeight / 2,
      wordWidth + size * 0.08,
      lineHeight,
    );
    ctx.clip();
    ctx.fillStyle = color;
    ctx.fillText(line.text, width / 2, y);
    ctx.restore();
  };
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].text,
      y = startY + i * lineHeight;
    const measured = ctx.measureText(text).width;
    if (style === "boxed") {
      ctx.fillStyle = "#101510e8";
      ctx.fillRect(
        (width - measured) / 2 - size * 0.3,
        y - lineHeight * 0.5,
        measured + size * 0.6,
        lineHeight,
      );
    }
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000000bb";
    ctx.lineWidth = size * (impact ? 0.2 : 0.12);
    ctx.strokeText(text, width / 2, y);
    ctx.fillStyle = style === "pop" ? project.accent : "#ffffff";
    ctx.fillText(text, width / 2, y);
    // Shape the full line once so cursive scripts and bidi text keep their order.
    lines[i].words.forEach((word, position) => {
      if (style === "karaoke") {
        if (word.index === active)
          paintWord(lines[i], position, y, measured, project.accent);
      } else if (isKey(word.index))
        paintWord(lines[i], position, y, measured, keyColor);
    });
  }
  drawEmoji(ctx, project, cue, time, width, top - size * 0.95, size);
}
