import { outputDuration, outputTimeAt, sourceClock } from "./cuts";
import { captionSpan } from "./caption-render";
import { headlineSpan, type OverlayBox, type Span } from "./overlay-render";
import { coveredArea, GAP, isBeside, textColumn } from "./picture-area";
import { levelAt, LEVELS_PER_SECOND, readLevels } from "./sound-levels";
import { ASPECTS, type Clip, type Cue, type Project } from "./types";
import { WAVE_SIZE, waveColor, waveHeight, waveStyle } from "./wave-settings";

type ClipRange = Pick<Clip, "start" | "end" | "cuts">;
/** How wide a wave is, in its own heights. */
const PROPORTION = 5;
/** Apps cover the end of vertical videos, so captions go below the wave. */
const VERTICAL_POSITION = 67;
const POSITION = 91;

/** The middle of a wave, in percent from the top. */
export function wavePosition(project: Project): number {
  const { aspect, wavePosition = "auto" } = project;
  if (wavePosition !== "auto") return wavePosition;
  const height = waveHeight(project);
  const words = captionSpan(project);
  const away = height / 2 + GAP;
  // Captions can be anywhere, so a wave goes where they leave some room.
  const places = words ? [words[1] + away, words[0] - away] : [];
  /** What it should not cover, and how bad that would be. */
  const others: [Span, number][] = words ? [[words, 1]] : [];
  if (isBeside(project)) {
    const title = headlineSpan(project);
    places.unshift(words ? (title[1] + words[0]) / 2 : 50);
    others.push([title, 1]);
  } else {
    // Areas are in whole pixels, so this is a frame with enough of them.
    const picture = coveredArea(project, ASPECTS[aspect] * 1000, 1000);
    const bottom = (picture.y + picture.height) / 10;
    places.unshift(
      aspect === "9:16" ? VERTICAL_POSITION : POSITION,
      bottom + away,
    );
    // What hides the end of a picture is better than what hides words.
    others.push([[picture.y / 10, bottom], 1 / 4]);
  }
  const covered = (place: number) =>
    others.reduce(
      (sum, [[from, to], weight]) =>
        sum +
        weight *
          Math.max(
            0,
            Math.min(place + height / 2, to) -
              Math.max(place - height / 2, from),
          ),
      0,
    );
  return places
    .map((place) => inFrame(place, height))
    .reduce((best, other) => (covered(other) < covered(best) ? other : best));
}
/** Stays away from the edges a little. */
const inFrame = (middle: number, height: number) =>
  Math.max(height / 2 + 1.5, Math.min(98.5 - height / 2, middle));
/** The place that a wave takes, however loud it is. */
export function waveArea(
  project: Project,
  width: number,
  height: number,
): OverlayBox {
  const { waveSize = WAVE_SIZE } = project;
  const size = (Math.min(width, height) * waveSize) / 100;
  const column = textColumn(project, width, height);
  const length = Math.min(column.width * 0.92, size * PROPORTION);
  const middle = inFrame(wavePosition(project), (size / height) * 100);
  return {
    x: column.x + (column.width - length) / 2,
    y: (height * middle) / 100 - size / 2,
    width: length,
    height: size,
  };
}

/** How loud it is some seconds before or after now; nothing past the end. */
type Hear = (seconds: number) => number | undefined;

let clock: { key: unknown[]; at: (played: number) => number } | undefined;
/** A clip can have thousands of cuts, and they are the same for every frame. */
function clockOf(range: ClipRange) {
  const key = [range.start, range.end, range.cuts];
  if (!clock || key.some((value, index) => value !== clock!.key[index]))
    clock = { key, at: sourceClock(range) };
  return clock.at;
}

/** Listens along the finished clip, so that nothing cut out of it is seen. */
export function hearAround(
  levels: Float32Array,
  range: ClipRange,
  time: number,
): Hear {
  if (time < range.start || time > range.end)
    return (seconds) => levelAt(levels, Math.abs(time + seconds));
  const now = outputTimeAt(range, time);
  const total = outputDuration(range);
  const at = clockOf(range);
  return (seconds) => {
    // The first frame is a picture of its own, so its wave is not empty.
    const played = Math.abs(now + seconds);
    return played > total ? undefined : levelAt(levels, at(played));
  };
}

let sample: { cues: readonly Cue[]; levels: Float32Array } | undefined;
/** The sample project has no sound, so its captions tell when it would. */
function sampleLevels({ cues, duration }: Pick<Project, "cues" | "duration">) {
  if (sample?.cues === cues) return sample.levels;
  const levels = new Float32Array(Math.ceil(duration * LEVELS_PER_SECOND));
  for (const { start, end } of cues)
    for (
      let index = Math.round(start * LEVELS_PER_SECOND);
      index < Math.min(levels.length, end * LEVELS_PER_SECOND);
      index++
    ) {
      const time = index / LEVELS_PER_SECOND;
      const syllable = Math.abs(Math.sin(time * 9.3 + Math.sin(time * 2.1)));
      levels[index] = 0.25 + 0.75 * syllable * (0.7 + 0.3 * Math.sin(time * 3));
    }
  sample = { cues, levels };
  return levels;
}
const SILENCE = new Float32Array();
const levelsOf = (project: Project) =>
  project.waveform?.levels
    ? readLevels(project.waveform.levels)
    : project.demo
      ? sampleLevels(project)
      : SILENCE;

type Drawing = {
  ctx: CanvasRenderingContext2D;
  area: OverlayBox;
  hear: Hear;
  /** Seconds since the start, for what moves by itself. */
  time: number;
};
/** Words are louder than their endings by less than it feels. */
const swing = (level: number) => level ** 1.5;

/** Bars that grow out of the middle and move to both sides. */
function drawBars({ ctx, area, hear }: Drawing) {
  const reach = 18;
  const pitch = area.width / (reach * 2 + 1);
  const thick = pitch * 0.56;
  ctx.beginPath();
  for (let index = -reach; index <= reach; index++) {
    const far = Math.abs(index);
    const taper = 1 - 0.6 * (far / reach) ** 2;
    const level = swing(hear(-far / LEVELS_PER_SECOND) ?? 0) * taper;
    bar(
      ctx,
      area.x + pitch * (index + reach + 0.5),
      area.y + area.height / 2,
      thick,
      Math.max(thick, area.height * level),
    );
  }
  ctx.fill();
}

/** Like a voice memo: the recording passes by, and what was heard has color. */
function drawMemo({ ctx, area, hear }: Drawing, now: number) {
  const step = 0.1;
  const pitch = area.width / 41;
  const thick = pitch * 0.5;
  const middle = area.x + area.width / 2;
  const first = Math.floor(now / step) - 20;
  const color = ctx.fillStyle;
  const alpha = ctx.globalAlpha;
  for (let index = first; index <= first + 41; index++) {
    const ahead = (index + 0.5) * step - now;
    const x = middle + (ahead / step) * pitch;
    const edge = Math.min(x - area.x, area.x + area.width - x) / area.width;
    if (edge <= 0) continue;
    const level =
      index < 0
        ? undefined
        : ((hear(ahead - 0.025) ?? 0) + (hear(ahead + 0.025) ?? 0)) / 2;
    const heard = ahead <= 0;
    ctx.fillStyle = heard ? color : "#ffffff";
    ctx.globalAlpha =
      alpha *
      Math.min(1, edge / 0.12) *
      (level === undefined ? 0.35 : heard ? 1 : 0.5);
    ctx.beginPath();
    bar(
      ctx,
      x,
      area.y + area.height / 2,
      thick,
      Math.max(thick, area.height * 0.92 * swing(level ?? 0)),
    );
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  bar(ctx, middle, area.y + area.height / 2, pitch * 0.22, area.height);
  ctx.fill();
  ctx.fillStyle = color;
}

/** Soft waves on top of each other that swell with the voice. */
function drawRibbon({ ctx, area, hear, time }: Drawing) {
  const points = 48;
  const middle = area.y + area.height / 2;
  const alpha = ctx.globalAlpha;
  // The mean of a few moments, as a wave has no edges.
  const levels = Array.from({ length: points + 1 }, (_, index) => {
    const back = Math.abs((index / points) * 2 - 1) * 0.5;
    const around = [-0.1, -0.05, 0, 0.05, 0.1].map(
      (offset) => hear(offset - back) ?? 0,
    );
    return around.reduce((sum, level) => sum + level, 0) / around.length;
  });
  for (const [scale, speed, waves, opacity] of [
    [1, 2.6, 7, 0.3],
    [0.8, -3.4, 9, 0.5],
    [0.5, 4.4, 12, 1],
  ]) {
    const heights = levels.map((level, index) => {
      const place = (index / points) * 2 - 1;
      const ripple = 0.66 + 0.34 * Math.sin(place * waves - time * speed);
      const taper = Math.cos((place * Math.PI) / 2) ** 0.8;
      return area.height * (0.012 + 0.488 * scale * level * ripple * taper);
    });
    ctx.globalAlpha = alpha * opacity;
    ctx.beginPath();
    ctx.moveTo(area.x, middle);
    const along = (from: number, to: number, side: 1 | -1) => {
      const step = Math.sign(to - from);
      for (let index = from; index !== to; index += step) {
        const x = (at: number) => area.x + (at / points) * area.width;
        const y = (at: number) => middle + side * heights[at];
        ctx.quadraticCurveTo(
          x(index),
          y(index),
          (x(index) + x(index + step)) / 2,
          (y(index) + y(index + step)) / 2,
        );
      }
    };
    along(0, points, -1);
    along(points, 0, 1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
}

/** Stacks of blocks, as on old hi-fi equipment. */
function drawBlocks({ ctx, area, hear }: Drawing) {
  const reach = 12;
  const rows = 7;
  const pitch = area.width / (reach * 2 + 1);
  const row = area.height / rows;
  const alpha = ctx.globalAlpha;
  for (const lit of [false, true]) {
    ctx.beginPath();
    for (let index = -reach; index <= reach; index++) {
      const far = Math.abs(index);
      const taper = 1 - 0.45 * (far / reach) ** 2;
      const level = swing(hear((-far * 1.4) / LEVELS_PER_SECOND) ?? 0) * taper;
      const high = Math.max(1, Math.round(level * rows));
      for (let number = 0; number < rows; number++)
        if (number < high === lit)
          ctx.rect(
            area.x + pitch * (index + reach) + pitch * 0.1,
            area.y + area.height - row * (number + 1) + row * 0.14,
            pitch * 0.8,
            row * 0.72,
          );
    }
    ctx.globalAlpha = alpha * (lit ? 1 : 0.16);
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
}

/** A bar with round ends, added to the current path. */
function bar(
  ctx: CanvasRenderingContext2D,
  x: number,
  middle: number,
  width: number,
  height: number,
) {
  if (typeof ctx.roundRect === "function")
    ctx.roundRect(x - width / 2, middle - height / 2, width, height, width / 2);
  else ctx.rect(x - width / 2, middle - height / 2, width, height);
}

/** Draws the wave of what is heard right now, and returns where it is. */
export function drawWave(
  ctx: CanvasRenderingContext2D,
  project: Project,
  range: ClipRange,
  time: number,
  width: number,
  height: number,
): OverlayBox | undefined {
  const style = waveStyle(project);
  if (style === "none") return;
  const area = waveArea(project, width, height);
  const hear = hearAround(levelsOf(project), range, time);
  const inside = time >= range.start && time <= range.end;
  const now = inside ? outputTimeAt(range, time) : time;
  const drawing = { ctx, area, hear, time: now };
  ctx.save();
  // Readable on bright pictures too.
  ctx.shadowColor = "#00000059";
  ctx.shadowBlur = area.height * 0.09;
  ctx.fillStyle = waveColor(project);
  if (style === "bars") drawBars(drawing);
  else if (style === "memo") drawMemo(drawing, now);
  else if (style === "ribbon") drawRibbon(drawing);
  else drawBlocks(drawing);
  ctx.restore();
  return area;
}
