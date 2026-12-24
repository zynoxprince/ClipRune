import {
  wrapCaption,
  wrapEvenly,
  captionDirection,
  type CaptionLine,
} from "./caption-layout";
import { captionFontSpec } from "./caption-fonts";
import {
  asWritten,
  cueIn,
  secondLanguage,
  translationOf,
} from "./caption-languages";
import { captionGroup, captionWords, secondLine } from "./caption-words";
import { speedOf } from "./cuts";
import { isKeyword, keywordsOf } from "./emphasis";
import { languageCode, type LanguageName } from "./languages";
import {
  contrastInk,
  roundedRect,
  spanAround,
  type OverlayBox,
  type Span,
} from "./overlay-render";
import { givenName, speakerColor } from "./speakers";
import { activeCue } from "./transcript";
import { ASPECTS, type Clip, type Cue, type Project } from "./types";
import { activeWordIndex } from "./word-times";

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
/** A second language is that large, in percent of the captions… */
export const SECOND_SIZE = 60;
/** …and that far below them, in its own letters. */
const SECOND_GAP = 0.18;
const secondShare = ({ captionSecondSize = SECOND_SIZE }: Partial<Project>) =>
  captionSecondSize / 100;

/**
 * Captions with two lines, or one loud word, in percent of the height. What
 * they say in a second language has two lines of its own.
 */
function usualSpan(
  project: Pick<
    Project,
    | "captionLanguage"
    | "captionPosition"
    | "captionSecond"
    | "captionSecondSize"
    | "captionStyle"
    | "cues"
  >,
  letters: number,
): Span {
  const { captionPosition, captionStyle } = project;
  const lines = captionStyle === "wordpop" ? 1 : 2;
  const loud = letters * (LOUDER[captionStyle] ?? 1);
  const below = secondLanguage(project)
    ? letters * secondShare(project) * (LINE * 2 + SECOND_GAP)
    : 0;
  return spanAround(captionPosition, loud * LINE * lines + below, 4);
}

/** A tag with the name of whoever talks, in letters of the captions. */
const NAME = { letters: 0.55, height: 0.92, gap: 0.24, edge: 2 } as const;
/** It goes above the captions if there is room, or else below them. */
function nameSpan([top, bottom]: Span, letters: number): Span {
  const [height, gap] = [NAME.height * letters, NAME.gap * letters];
  const from =
    top - gap - height >= NAME.edge ? top - gap - height : bottom + gap;
  return [from, from + height];
}

/** The place of captions, and of the names that belong to them. */
export function captionSpan(
  project: Parameters<typeof usualSpan>[0] &
    Pick<Project, "aspect" | "captionNames" | "fontSize" | "speakers">,
): Span | undefined {
  if (project.captionStyle === "none") return;
  const letters = project.fontSize * ASPECTS[project.aspect];
  const words = usualSpan(project, letters);
  const named =
    project.captionNames &&
    project.speakers?.some((_, speaker) => givenName(project, speaker));
  if (!named) return words;
  const name = nameSpan(words, letters);
  return [Math.min(words[0], name[0]), Math.max(words[1], name[1])];
}

/** The colors of a caption: its text, its key words, and what it marks. */
function inkOf(
  project: Project,
  { speaker }: Cue,
): { text: string; key: string; accent: string } {
  const { accent, captionColor: text = "#ffffff", captionStyle } = project;
  if (!project.captionSpeakers || speaker === undefined)
    return { text, accent, key: captionStyle === "pop" ? text : accent };
  const own = speakerColor(project, speaker);
  // Key words must still be different.
  const other = own === text.toLowerCase() ? accent : text;
  switch (captionStyle) {
    case "pop":
      return { text, accent: own, key: other };
    case "glow":
    case "karaoke":
    case "highlight":
      return { text, accent: own, key: own };
    default:
      return { text: own, accent, key: other };
  }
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

/** Some languages have capitals of their own, such as the Turkish "İ". */
function applyCase(
  text: string,
  casing: Project["captionCase"],
  language?: LanguageName,
) {
  const code = language && languageCode(language);
  if (casing === "lower")
    return code ? text.toLocaleLowerCase(code) : text.toLowerCase();
  if (casing === "upper")
    return code ? text.toLocaleUpperCase(code) : text.toUpperCase();
  return text;
}
const casingOf = ({ captionCase = "auto", captionStyle: style }: Project) =>
  captionCase === "auto" && (style === "impact" || style === "wordpop")
    ? "upper"
    : captionCase;

/** Paints a line in its style, without what is special about its words. */
function paintLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  { x, y, size }: { x: number; y: number; size: number },
  look: {
    style: Project["captionStyle"];
    /** How strong its outline is, where 1 is that of the style. */
    outline: number;
    color: string;
    accent: string;
  },
) {
  const { style, outline, color, accent } = look;
  if (style === "boxed") {
    const measured = ctx.measureText(text).width;
    ctx.fillStyle = "#101510e8";
    ctx.fillRect(
      x - measured / 2 - size * 0.3,
      y - size * LINE * 0.5,
      measured + size * 0.6,
      size * LINE,
    );
  }
  if (style === "glow") {
    ctx.save();
    ctx.shadowColor = accent;
    ctx.fillStyle = accent;
    for (const blur of [0.9, 0.45, 0.2]) {
      ctx.shadowBlur = size * blur;
      ctx.fillText(text, x, y);
    }
    ctx.restore();
  } else if (outline > 0) {
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000000bb";
    ctx.lineWidth = size * (style === "impact" ? 0.2 : 0.12) * outline;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/** What captions say in a second language, in lines of its own below them. */
type Below = { lines: string[]; size: number; height: number };
/** A loud font of a style is for the captions alone. */
const secondFont = (
  { captionFont, captionStyle }: Project,
  size: number,
): string =>
  fontFor(
    { captionFont, captionStyle: captionStyle === "serif" ? "serif" : "clean" },
    size,
  );
function layBelow(
  ctx: CanvasRenderingContext2D,
  project: Project,
  text: string,
  /** The size of letters that are neither loud nor small. */
  letters: number,
  width: number,
): Below {
  const size = letters * secondShare(project);
  ctx.font = secondFont(project, size);
  const lines = wrapEvenly(
    text,
    width * 0.85,
    (text) => ctx.measureText(text).width,
  ).map(({ text }) => text);
  return { lines, size, height: (lines.length * LINE + SECOND_GAP) * size };
}
/** It is not split into short bursts like the captions, so it stays calm. */
function drawBelow(
  ctx: CanvasRenderingContext2D,
  project: Project,
  { lines, size, height }: Below,
  { text, accent }: { text: string; accent: string },
  top: number,
  width: number,
  /** Seconds that the caption has been there in the finished clip. */
  elapsed: number,
): number {
  const { captionStyle: style, captionOutline = 100 } = project;
  const { captionSecondColor: own = "text" } = project;
  const color = own === "text" ? text : own === "accent" ? accent : own;
  const [x, middle] = [width / 2, top + height / 2];
  const arrives = arrive(ctx, project, elapsed, x, middle, size * LINE);
  ctx.save();
  ctx.font = secondFont(project, size);
  let widest = 0;
  lines.forEach((line, at) => {
    ctx.direction = captionDirection(line);
    widest = Math.max(widest, ctx.measureText(line).width);
    paintLine(
      ctx,
      line,
      { x, y: top + size * (SECOND_GAP + LINE * (at + 0.5)), size },
      {
        ...{ color, accent, outline: captionOutline / 100 },
        style: style === "boxed" || style === "glow" ? style : "clean",
      },
    );
  });
  ctx.restore();
  if (arrives) ctx.restore();
  return widest;
}
/** Moves what follows by how far it still has to go. Says if it has to. */
function arrive(
  ctx: CanvasRenderingContext2D,
  { captionAnimation }: Project,
  elapsed: number,
  x: number,
  middle: number,
  lineHeight: number,
): boolean {
  const entrance = captionEntrance(captionAnimation, elapsed);
  if (!entrance) return false;
  ctx.save();
  ctx.globalAlpha = entrance.alpha;
  ctx.translate(x, middle + entrance.rise * lineHeight);
  ctx.scale(entrance.scale, entrance.scale);
  ctx.translate(-x, -middle);
  return true;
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
 * Draws who talks, at a place that does not depend on how much they say.
 * Returns the room that it takes above the caption, in percent of the height.
 */
function drawName(
  ctx: CanvasRenderingContext2D,
  project: Project,
  { speaker }: Cue,
  /** What the caption covers, in percent of the height. */
  words: Span,
  width: number,
  height: number,
): number {
  const name = project.captionNames && givenName(project, speaker);
  if (!name || speaker === undefined) return 0;
  const size = (width * project.fontSize) / 100;
  const letters = (size / height) * 100;
  const usual = usualSpan(project, letters);
  const [from, to] = nameSpan(
    [Math.min(words[0], usual[0]), Math.max(words[1], usual[1])],
    letters,
  );
  const [top, bottom] = [(height * from) / 100, (height * to) / 100];
  const color = speakerColor(project, speaker);
  ctx.save();
  ctx.direction = captionDirection(name);
  ctx.font = fontFor(project, size * NAME.letters);
  const fit = Math.min(1, (width * 0.8) / ctx.measureText(name).width);
  if (fit < 1) ctx.font = fontFor(project, size * NAME.letters * fit);
  const wide = ctx.measureText(name).width + size * 0.6;
  roundedRect(ctx, (width - wide) / 2, top, wide, bottom - top, size * 0.26);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = contrastInk(color);
  // Most letters are high ones, so their middle is above that of a line.
  ctx.fillText(name, width / 2, (top + bottom) / 2 + size * 0.03);
  ctx.restore();
  return from < words[0] ? words[0] - from + NAME.gap * letters : 0;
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
  const original = activeCue(project.cues, time);
  if (!original || project.captionStyle === "none") return;
  // Things move as fast as ever, however fast the clip plays.
  const speed = clip ? speedOf(clip) : 1;
  const since = (start: number) => (time - start) / speed;
  const style = project.captionStyle;
  const written = asWritten(project);
  const cue = cueIn(original, written.language);
  const language = translationOf(cue)?.language;
  const words = captionWords(written, cue, clip?.cuts);
  if (!words.tokens.length) return;
  const spoken = activeWordIndex(time, cue, words.tokens.length, words.timings);
  const group = captionGroup(words, cue, spoken, project.captionWordLimit);
  const { tokens } = group;
  const active = spoken - group.from;
  const loud = LOUDER[style] ?? 1;
  let size = ((width * project.fontSize) / 100) * loud;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const outline = (project.captionOutline ?? 100) / 100;
  const ink = inkOf(project, cue);
  const keywordOn =
    !!project.captionKeywords && style !== "karaoke" && style !== "highlight";
  // Somebody has picked words of what was said. In another language, they are
  // the ones that would be picked there.
  const keywords =
    cue === original || !original.keywords?.length
      ? cue.keywords
      : keywordsOf(cue, written.cues);
  // Whatever everybody can read of it, a word is as important as it was said.
  const isKey = (index: number) =>
    keywordOn && isKeyword({ keywords }, words.said[group.from + index]);
  const direction = captionDirection(cue.text);
  const casing = casingOf(project);
  const second = secondLine(project, original, clip?.cuts);
  const secondText =
    second && applyCase(second.text, project.captionCase, second.language);
  /** The second language below captions of this size. */
  const layOut = () =>
    secondText
      ? layBelow(ctx, project, secondText, size / loud, width)
      : undefined;
  /** Returns how much higher everything has to be that is above the words. */
  const nameAt = (top: number, bottom: number) => {
    const words: Span = [(top / height) * 100, (bottom / height) * 100];
    return (drawName(ctx, project, cue, words, width, height) * height) / 100;
  };
  /** Where a block of this height begins, within the frame in any case. */
  const topOf = (blockHeight: number) =>
    Math.max(
      height * 0.04,
      Math.min(
        (height * project.captionPosition) / 100 - blockHeight / 2,
        height * 0.96 - blockHeight,
      ),
    );

  if (style === "wordpop") {
    // One word at a time, big, with a quick pop as each word lands.
    const raw = tokens[active] ?? "";
    const text = applyCase(
      raw.replace(/\s*[-–—.,;:!?…]+$/u, "") || raw,
      casing,
      language,
    );
    const below = layOut();
    /** Room for a word that fits, so that the others do not move with it. */
    const room = size * 0.62;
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
    const y = below
      ? topOf(room * 2 + below.height) + room
      : Math.max(
          height * 0.04 + half,
          Math.min(
            (height * project.captionPosition) / 100,
            height * 0.96 - half,
          ),
        );
    const bottom = below ? y + room + below.height : y + half;
    ctx.save();
    ctx.translate(width / 2, y);
    ctx.scale(pop, pop);
    if (outline > 0) {
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#000000cc";
      ctx.lineWidth = size * 0.2 * outline;
      ctx.strokeText(text, 0, 0);
    }
    ctx.fillStyle = isKey(active) ? ink.key : ink.text;
    ctx.fillText(text, 0, 0);
    ctx.restore();
    const measured = Math.max(
      ctx.measureText(text).width,
      below
        ? drawBelow(ctx, project, below, ink, y + room, width, since(cue.start))
        : 0,
    );
    drawEmoji(
      ctx,
      project,
      cue,
      since(cue.start),
      width,
      y - size * 1.25 - nameAt(y - half, bottom),
      size * 0.7,
    );
    return {
      x: (width - measured) / 2,
      y: y - half,
      width: measured,
      height: bottom - (y - half),
    };
  }

  const shown = applyCase(tokens.join(" "), casing, language);
  const measure = (text: string) => ctx.measureText(text).width;
  const wrap = () => {
    const below = layOut();
    ctx.font = fontFor(project, size);
    ctx.direction = direction;
    const own = wrapCaption(shown, width * 0.85, measure).length * size * LINE;
    return { below, own, all: own + (below?.height ?? 0) };
  };
  let block = wrap();
  // Fit unusually long imported captions and keep their block inside the frame.
  while (block.all > height * 0.75 && size > width * 0.015) {
    size *= 0.9;
    block = wrap();
  }
  const { below } = block;
  const lines = wrapEvenly(shown, width * 0.85, measure);
  const lineHeight = size * LINE;
  const top = topOf(block.all);
  const startY = top + lineHeight / 2;
  const middle = top + block.own / 2;
  const arrives = arrive(
    ctx,
    project,
    since(group.start),
    width / 2,
    middle,
    lineHeight,
  );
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
    paintLine(
      ctx,
      text,
      { x: width / 2, y, size },
      {
        ...{ style, outline, accent: ink.accent },
        color: style === "pop" ? ink.accent : ink.text,
      },
    );
    // Shape the full line once so cursive scripts and bidi text keep their order.
    line.words.forEach((word, position) => {
      if (style === "karaoke") {
        if (word.index === active)
          paintWord(line, position, y, measured, ink.accent);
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
        ctx.fillStyle = ink.accent;
        ctx.fill();
        ctx.clip();
        ctx.fillStyle = contrastInk(ink.accent);
        ctx.fillText(text, width / 2, y);
        ctx.restore();
      } else if (isKey(word.index))
        paintWord(line, position, y, measured, ink.key);
    });
    if (revealed) ctx.restore();
  }
  if (arrives) ctx.restore();
  if (below)
    widest = Math.max(
      widest,
      drawBelow(
        ctx,
        project,
        below,
        ink,
        top + block.own,
        width,
        since(cue.start),
      ),
    );
  drawEmoji(
    ctx,
    project,
    cue,
    since(cue.start),
    width,
    top - size * 0.95 - nameAt(top, top + block.all),
    size,
  );
  return {
    x: (width - widest) / 2,
    y: top,
    width: widest,
    height: block.all,
  };
}
