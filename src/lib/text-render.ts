import { shownText, type Bleeping } from "./bleeps";
import { captionFontSpec } from "./caption-fonts";
import {
  captionDirection,
  graphemes,
  wrapCaption,
  wrapEvenly,
} from "./caption-layout";
import { captionEntrance, EMOJI_FONT } from "./caption-render";
import { outputClock, type ClipRange } from "./cuts";
import { contrastInk, roundedRect, type OverlayBox } from "./overlay-render";
import { letterSize } from "./text-sizes";
import type { Project, TextOverlay } from "./types";

/** What texts take from the project that they are in. */
type Written = Pick<Project, "accent" | "aspect" | "captionFont"> &
  Bleeping &
  Partial<Pick<Project, "cues">>;
/** A text that was drawn, with the box that it fills before it is turned. */
export type DrawnText = { id: string; box: OverlayBox; angle: number };

/** How far lines are apart, in letters, so that their boxes touch. */
export const TEXT_LINE = 1.38;
/** Room beside the letters: in a box, and for an outline. */
const BOX_PAD = 0.42;
const PLAIN_PAD = 0.1;
/** Shares of the frame that a text can fill. */
const WIDEST = 0.94;
const TALLEST = 0.8;
/** How near it can come to an edge, as a share of the short side. */
const MARGIN = 0.015;
/** Seconds in which it leaves again. */
const LEAVING = 0.2;
/** Letters in a second, or more where there is little time for them. */
const TYPING = 24;
const TYPING_SHARE = 0.6;
/** Closer than any two frames. */
const SAME = 0.0005;

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
/** Emoji by themselves are pictures, without a box or an outline. */
export function isSticker(text: string): boolean {
  const parts = graphemes(text.replace(/\s+/gu, ""));
  return parts.length > 0 && parts.every((part) => EMOJI.test(part));
}

/** What is on the picture at some moment, in the order in which it is drawn. */
export function textsAt(
  texts: readonly TextOverlay[] | undefined,
  range: ClipRange,
  time: number,
): TextOverlay[] {
  // The very last frame shows what ends with the clip.
  const at = Math.abs(time - range.end) < SAME ? range.end - 2 * SAME : time;
  return (texts ?? []).filter(
    ({ start, end, text }) => at >= start && at < end && !!text.trim(),
  );
}
/** The same texts, all there: nothing moves in a picture that stands still. */
export const standing = (texts: readonly TextOverlay[] | undefined) =>
  texts?.map((item): TextOverlay => ({ ...item, animation: "none" }));

/** Whether somebody sees how it is written. */
export const isTyped = ({ animation, text }: TextOverlay) =>
  animation === "type" && !isSticker(text);
/** Letters per second, for a text that is there for so many seconds. */
const typingPace = (text: string, seconds: number) =>
  Math.max(
    TYPING,
    graphemes(text).length / Math.max(seconds * TYPING_SHARE, SAME),
  );
/** How long it takes until all of it is written. */
export const typingSeconds = (text: string, seconds: number) =>
  graphemes(text).length / typingPace(text, seconds);

/** How much of a text is there, in seconds that somebody watches. */
function presence(item: TextOverlay, range: ClipRange, time: number) {
  const { animation = "none", start, end, text } = item;
  const all = { alpha: 1, scale: 1, rise: 0, typed: Infinity };
  if (animation === "none" || time < range.start - SAME) return all;
  if (time > range.end + SAME) return all;
  const clock = outputClock(range);
  const now = clock(time);
  const since = now - clock(start);
  const alpha =
    end >= range.end - SAME
      ? 1
      : Math.max(0, Math.min(1, (clock(end) - now) / LEAVING));
  // What went on before the clip begins is there already.
  if (start < range.start - SAME) return { ...all, alpha };
  if (isTyped(item)) {
    const pace = typingPace(text, clock(end) - clock(start));
    return { ...all, alpha, typed: Math.floor(since * pace) + 1 };
  }
  const entrance = captionEntrance(
    animation === "type" ? "pop" : animation,
    since,
  );
  if (!entrance) return { ...all, alpha };
  return {
    ...all,
    ...entrance,
    // The first frame of a clip is often its cover, so nothing is missing.
    alpha: start <= range.start + SAME ? alpha : alpha * entrance.alpha,
  };
}

/** What a box covers once it is turned, all in one unit. */
export function turned(
  { width, height }: { width: number; height: number },
  angle: number,
) {
  const turn = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  return {
    width: width * cos + height * sin,
    height: width * sin + height * cos,
  };
}

/** The middle of something that stays inside, or is centered if it cannot. */
function within(middle: number, size: number, all: number, margin: number) {
  const reach = size / 2 + margin;
  return reach * 2 >= all
    ? all / 2
    : Math.max(reach, Math.min(all - reach, middle));
}

/** Draw every text of a moment, and tell where each of them is. */
export function drawTexts(
  ctx: CanvasRenderingContext2D,
  project: Written,
  texts: readonly TextOverlay[] | undefined,
  range: ClipRange,
  time: number,
  width: number,
  height: number,
): DrawnText[] {
  return textsAt(texts, range, time).map((item) => {
    ctx.save();
    const seen = presence(item, range, time);
    const drawn = drawText(ctx, project, item, seen, width, height);
    ctx.restore();
    return drawn;
  });
}

function drawText(
  ctx: CanvasRenderingContext2D,
  project: Written,
  item: TextOverlay,
  { alpha, scale, rise, typed }: ReturnType<typeof presence>,
  width: number,
  height: number,
): DrawnText {
  const words = shownText(project, item.text.trim());
  const sticker = isSticker(words);
  const style = sticker ? "shadow" : item.style;
  const color = item.color === "accent" ? project.accent : item.color;
  const direction = captionDirection(words);
  ctx.direction = direction;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const measure = (text: string) => ctx.measureText(text).width;
  let size = (width * letterSize(item.size, project.aspect)) / 100;
  const padding = () => size * (style === "box" ? BOX_PAD : PLAIN_PAD);
  const layout = (wrap = wrapCaption) => {
    const room = width * WIDEST - 2 * padding();
    ctx.font = sticker
      ? `${size}px ${EMOJI_FONT}`
      : (captionFontSpec(item.font ?? project.captionFont, size) ??
        `800 ${size}px Arial, sans-serif`);
    return words
      .split("\n")
      .flatMap((part) =>
        part.trim() ? wrap(part, room, measure).map(({ text }) => text) : [""],
      );
  };
  let lines = layout();
  while (
    lines.length * size * TEXT_LINE > height * TALLEST &&
    size > width * 0.015
  ) {
    size *= 0.92;
    lines = layout();
  }
  lines = layout(wrapEvenly);
  const pad = padding();
  const reaches = lines.map((line) => (line ? measure(line) / 2 + pad : 0));
  // Emoji fill more or less of their line, depending on who made them.
  const glyphs = sticker ? ctx.measureText(lines[0]) : undefined;
  const above = glyphs?.actualBoundingBoxAscent ?? size / 2;
  const below = glyphs?.actualBoundingBoxDescent ?? size / 2;
  const lineHeight = sticker ? above + below : size * TEXT_LINE;
  const lowered = sticker ? (above - below) / 2 : 0;
  const box = {
    width: Math.max(...reaches) * 2,
    height: lines.length * lineHeight,
  };

  const { angle = 0 } = item;
  const covered = turned(box, angle);
  const margin = Math.min(width, height) * MARGIN;
  const x = within((width * item.x) / 100, covered.width, width, margin);
  const y = within((height * item.y) / 100, covered.height, height, margin);
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.translate(0, rise * lineHeight);
  ctx.scale(scale, scale);

  let left = typed;
  const rows = lines.flatMap((text, index) => {
    const letters = graphemes(text);
    const count = Math.max(0, Math.min(left, letters.length));
    left -= letters.length;
    if (!count) return [];
    const reach = reaches[index];
    const middle =
      item.align === "left"
        ? reach - box.width / 2
        : item.align === "right"
          ? box.width / 2 - reach
          : 0;
    // Letters that are still to come keep their place, so nothing moves.
    const shown =
      count < letters.length
        ? measure(letters.slice(0, count).join("")) + 2 * pad
        : reach * 2;
    return [
      {
        text,
        middle,
        level: (index + 0.5) * lineHeight - box.height / 2,
        from: direction === "rtl" ? middle + reach - shown : middle - reach,
        width: shown,
        whole: count === letters.length,
      },
    ];
  });
  const dark = contrastInk(color) === "#ffffff";
  if (style === "box") {
    // Every box first, so that none covers a letter of the line before it.
    ctx.fillStyle = color;
    for (const row of rows) {
      roundedRect(
        ctx,
        row.from,
        row.level - lineHeight / 2 - 0.5,
        row.width,
        lineHeight + 1,
        size * 0.26,
      );
      ctx.fill();
    }
    ctx.fillStyle = contrastInk(color);
  } else {
    ctx.fillStyle = color;
    if (style === "outline") {
      ctx.lineJoin = "round";
      ctx.lineWidth = size * 0.2;
      ctx.strokeStyle = dark ? "#ffffffe6" : "#000000d9";
    } else {
      ctx.shadowColor = sticker
        ? "#00000059"
        : dark
          ? "#ffffffb3"
          : "#000000b3";
      ctx.shadowBlur = size * (sticker ? 0.12 : 0.3);
      ctx.shadowOffsetY = size * 0.04;
    }
  }
  for (const row of rows) {
    if (!row.whole) {
      ctx.save();
      ctx.beginPath();
      // Just past the last letter, before the outline of the next one.
      const edge = pad - size * 0.05;
      ctx.rect(
        direction === "rtl" ? row.from + edge : row.from - size,
        row.level - lineHeight,
        row.width - edge + size,
        lineHeight * 2,
      );
      ctx.clip();
    }
    const level = row.level + lowered;
    if (style === "outline") ctx.strokeText(row.text, row.middle, level);
    ctx.fillText(row.text, row.middle, level);
    if (!row.whole) ctx.restore();
  }
  return {
    id: item.id,
    box: { x: x - box.width / 2, y: y - box.height / 2, ...box },
    angle,
  };
}
