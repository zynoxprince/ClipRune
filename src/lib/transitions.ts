import { momentsOf, speedOf, type ClipRange } from "./cuts";
import type { Transition } from "./types";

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

/** Rendering asks for the same clip every frame; clips update immutably. */
const known = new WeakMap<ClipRange, ReturnType<typeof momentsOf>>();
function cachedMoments(clip: ClipRange) {
  let moments = known.get(clip);
  if (!moments) known.set(clip, (moments = momentsOf(clip)));
  return moments;
}

/** How the change between two moments of a clip looks at some source time. */
export function changeAt(
  transition: Transition | undefined,
  clip: ClipRange,
  time: number,
): PictureChange {
  if (!transition || transition === "none") return UNCHANGED;
  const moments = cachedMoments(clip);
  const index = moments.findIndex(
    ({ start, end }) => time >= start - 1e-3 && time < end,
  );
  if (index < 0) return UNCHANGED;
  const { start, end } = moments[index];
  const most = (end - start) / 2;
  const speed = speedOf(clip);
  const before = Math.min(most, LENGTHS[transition].before * speed);
  const after = Math.min(most, LENGTHS[transition].after * speed);
  /** From 0 to 1 while this moment leaves. */
  const leaving =
    index < moments.length - 1 ? Math.max(0, 1 - (end - time) / before) : 0;
  /** From 1 to 0 once this moment has come. */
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
