import { z } from "zod";
import { PROJECT_LIMITS } from "./project-limits";
import { READING_SPEED } from "./recording";

const id = z.string().max(500).optional();
const choices = z.object({
  devices: z
    .object({
      camera: id,
      microphone: id,
      facing: z.enum(["user", "environment"]),
    })
    .catch({ facing: "user" }),
  /** Seconds to get ready. */
  countdown: z.literal([0, 3, 10]).catch(3),
  /** What somebody wants to read, also after closing the tab by mistake. */
  script: z.string().max(PROJECT_LIMITS.scriptCharacters).catch(""),
  /** Words in a minute. */
  speed: z
    .number()
    .min(READING_SPEED.min)
    .max(READING_SPEED.max)
    .catch(READING_SPEED.usual),
  /** Let ClipRune decide what is seen of a screen, and of a camera. */
  views: z.boolean().catch(true),
  /** A clip can be heard while somebody talks over it. */
  headphones: z.boolean().catch(false),
});
/** How somebody likes to record. It stays in this browser. */
export type RecordingChoices = z.infer<typeof choices>;

const KEY = "cliprune:recording";
/** What they chose last time, as far as it still makes sense. */
export function readChoices(): RecordingChoices {
  let stored: unknown;
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    // Unreadable or not allowed: everybody starts with the usual ones.
  }
  return choices.catch(() => choices.parse({})).parse(stored);
}
export function keepChoices(next: RecordingChoices) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // They are only a convenience.
  }
}
