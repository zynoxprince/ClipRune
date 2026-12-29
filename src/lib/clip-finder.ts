import { z } from "zod";
import { NO_FINISH, type FinishOptions } from "./finish-clips";

/** Where moments are looked for: in this browser, or by an AI model. */
export type FinderPlace = "device" | "ai";
export type FinderOptions = {
  /** Unset until somebody chooses; then AI is used once there is a key. */
  place?: FinderPlace;
  minDuration: number;
  maxDuration: number;
  count: number;
  /** What to look for, in the person's own words. Never saved. */
  focus: string;
  finish: FinishOptions;
  /** Let the crop of new clips follow faces. */
  faces: boolean;
  /** Let new clips switch between the views of a split screen. */
  views: boolean;
};
export const DEFAULT_FINDER: FinderOptions = {
  minDuration: 15,
  maxDuration: 60,
  count: 5,
  focus: "",
  finish: NO_FINISH,
  faces: true,
  views: true,
};
export const CLIP_COUNTS = [3, 5, 8, 10] as const;
export const CLIP_LENGTHS = [
  { id: "short", minDuration: 10, maxDuration: 30 },
  { id: "standard", minDuration: 15, maxDuration: 60 },
  { id: "long", minDuration: 45, maxDuration: 90 },
] as const;

/** Seconds. Most platforms take videos of this length as short ones. */
const SHORT_VIDEO = 180;
/** Whether something is a clip as it is, and has no others to find in it. */
export const isShort = ({ duration }: { duration: number }): boolean =>
  duration <= SHORT_VIDEO;

export const finderPlace = (
  { place }: Pick<FinderOptions, "place">,
  hasKey: boolean,
): FinderPlace => place ?? (hasKey ? "ai" : "device");

type Lengths = Pick<FinderOptions, "minDuration" | "maxDuration">;
/** Why these lengths cannot work for a video, in words for its owner. */
export function lengthProblem(
  { minDuration, maxDuration }: Lengths,
  duration: number,
): string | undefined {
  if (
    !Number.isInteger(minDuration) ||
    !Number.isInteger(maxDuration) ||
    minDuration < 5 ||
    minDuration > 120 ||
    maxDuration < 10 ||
    maxDuration > 180
  )
    return "Choose whole seconds: a minimum from 5 to 120 and a maximum from 10 to 180.";
  if (minDuration > maxDuration)
    return "The minimum length must not be longer than the maximum.";
  if (minDuration > duration)
    return `This source is only ${Math.floor(duration)} seconds long. Choose a shorter minimum, or create a clip manually.`;
}

const savedSchema = z
  .object({
    place: z.enum(["device", "ai"]).optional(),
    minDuration: z.number(),
    maxDuration: z.number(),
    count: z.number().refine((count) => CLIP_COUNTS.some((n) => n === count)),
    finish: z.object({
      template: z.string().max(40).optional(),
      keywords: z.boolean(),
      tighten: z.boolean(),
      title: z.boolean(),
      // Choices saved by earlier versions know nothing about these.
      post: z.boolean().default(false),
      loudness: z.boolean().default(false),
      noise: z.boolean().default(false),
    }),
    faces: z.boolean().default(DEFAULT_FINDER.faces),
    views: z.boolean().default(DEFAULT_FINDER.views),
  })
  .refine((lengths) => !lengthProblem(lengths, Infinity));

/** Everything worth keeping for the next video. */
export const serializeFinder = ({ focus: _focus, ...saved }: FinderOptions) => {
  void _focus;
  return JSON.stringify(saved);
};
/** Saved choices, or the defaults when they are missing or damaged. */
export function parseFinder(saved: string | null): FinderOptions {
  try {
    return { ...DEFAULT_FINDER, ...savedSchema.parse(JSON.parse(saved ?? "")) };
  } catch {
    return DEFAULT_FINDER;
  }
}
