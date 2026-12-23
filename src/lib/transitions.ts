import { JUMP_SECONDS, keptRanges, speedOf, type ClipRange } from "./cuts";
import type { Part, SoundSettings, Transition, VisualSettings } from "./types";

export const TRANSITIONS: {
  value: Transition;
  label: string;
  hint: string;
}[] = [
  { value: "none", label: "None", hint: "Goes straight to the next moment." },
  { value: "flash", label: "Flash", hint: "The next moment lights up." },
  { value: "fade", label: "Fade", hint: "Goes dark for the blink of an eye." },
  { value: "zoom", label: "Zoom", hint: "Rushes into the next moment." },
  {
    value: "slide",
    label: "Slide",
    hint: "The next moment comes in sideways.",
  },
];
/** What is seen and heard where one moment ends and the next begins. */
export type Between = { transition: Transition; sound: boolean };
export const betweenIn = ({
  transition = "none",
  soundFor,
}: Pick<VisualSettings, "transition"> &
  Pick<SoundSettings, "soundFor">): Between => ({
  transition,
  sound: !!soundFor?.includes("jumps"),
});

/** Seconds of the finished clip that a change takes, up to a jump and after it. */
const LENGTHS = {
  flash: { before: 0.08, after: 0.32 },
  fade: { before: 0.24, after: 0.28 },
  zoom: { before: 0.16, after: 0.36 },
  slide: { before: 0.18, after: 0.32 },
} as const;

/** What a change does to the picture. The text on top stays readable. */
export type PictureChange = {
  /** Extra zoom, where 1 adds none. */
  zoom: number;
  /** How many widths the picture is off to the right, or to the left below 0. */
  shift: number;
  /** A color over the picture. */
  veil?: { color: string; opacity: number };
};
const UNCHANGED: PictureChange = { zoom: 1, shift: 0 };

/** Nobody sees what is there for a shorter time than this. */
const UNSEEN = 0.1;
/**
 * What a clip shows, one shot after the other. Another one begins where the clip
 * jumps to another moment, and where the next of several videos begins.
 */
export function shotsOf(clip: ClipRange, parts: readonly Part[] = []) {
  const joints = parts.slice(1).map(({ start }) => start);
  const shots: { start: number; end: number }[] = [];
  for (const [start, end] of keptRanges(clip)) {
    const last = shots.at(-1);
    const isOther = (until: number) =>
      start - until >= JUMP_SECONDS ||
      joints.some((at) => at > until - UNSEEN && at < start + UNSEEN);
    if (last && !isOther(last.end)) last.end = end;
    else shots.push({ start, end });
    for (const at of joints) {
      if (at < start + UNSEEN || at > end - UNSEEN) continue;
      shots[shots.length - 1].end = at;
      shots.push({ start: at, end });
    }
  }
  return shots;
}

/** Rendering asks for the same clip every frame; clips update immutably. */
const known = new WeakMap<
  ClipRange,
  { parts?: readonly Part[]; shots: ReturnType<typeof shotsOf> }
>();
function cachedShots(clip: ClipRange, parts?: readonly Part[]) {
  let entry = known.get(clip);
  if (!entry || entry.parts !== parts)
    known.set(clip, (entry = { parts, shots: shotsOf(clip, parts) }));
  return entry.shots;
}

/** How the change between two shots of a clip looks at some source time. */
export function changeAt(
  transition: Transition | undefined,
  clip: ClipRange,
  time: number,
  /** Where the source was made of several videos. */
  parts?: readonly Part[],
): PictureChange {
  if (!transition || transition === "none") return UNCHANGED;
  const shots = cachedShots(clip, parts);
  const index = shots.findIndex(
    ({ start, end }) => time >= start - 1e-3 && time < end,
  );
  if (index < 0) return UNCHANGED;
  const { start, end } = shots[index];
  const most = (end - start) / 2;
  const speed = speedOf(clip);
  const before = Math.min(most, LENGTHS[transition].before * speed);
  const after = Math.min(most, LENGTHS[transition].after * speed);
  /** From 0 to 1 while this shot leaves. */
  const leaving =
    index < shots.length - 1 ? Math.max(0, 1 - (end - time) / before) : 0;
  /** From 1 to 0 once this shot has come. */
  const coming = index
    ? Math.min(1, Math.max(0, 1 - (time - start) / after))
    : 0;
  if (!leaving && !coming) return UNCHANGED;
  switch (transition) {
    case "flash":
      return {
        ...UNCHANGED,
        veil: {
          color: "#ffffff",
          opacity: 0.45 * leaving ** 2 + 0.95 * coming ** 2,
        },
      };
    case "fade":
      return {
        ...UNCHANGED,
        veil: { color: "#000000", opacity: smooth(leaving + coming) },
      };
    case "zoom":
      return { zoom: 1 + 0.3 * leaving ** 2 + 0.4 * coming ** 3, shift: 0 };
    case "slide":
      return { zoom: 1, shift: coming ** 3 - leaving ** 2 };
  }
}
const smooth = (share: number) => share * share * (3 - 2 * share);
