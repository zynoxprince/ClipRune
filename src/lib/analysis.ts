import { z } from "zod";
import { partRanges, rangeAt, type Parts } from "./parts";
import { PROJECT_LIMITS } from "./project-limits";
export const analysisSchema = z
  .object({
    model: z
      .string()
      .min(3)
      .max(150)
      .regex(/^[a-zA-Z0-9_.:/-]+$/),
    duration: z.number().positive().max(86400),
    minDuration: z.number().int().min(5).max(120),
    maxDuration: z.number().int().min(10).max(180),
    count: z.number().int().min(1).max(10),
    focus: z.string().max(1000),
    /** Several recordings in one source, and where each of them begins. */
    parts: z
      .array(z.object({ start: z.number().nonnegative() }))
      .max(PROJECT_LIMITS.parts)
      .optional(),
    cues: z
      .array(
        z.object({
          start: z.number().nonnegative(),
          end: z.number().positive(),
          text: z.string().min(1).max(10000),
        }),
      )
      .min(1)
      .max(10000),
  })
  .refine(
    (d) => d.minDuration <= d.maxDuration,
    "Minimum duration exceeds maximum",
  )
  .refine(
    (d) => d.minDuration <= d.duration,
    "Source is shorter than the minimum clip length",
  )
  .refine(
    (d) => d.cues.every((c) => c.end > c.start && c.end <= d.duration + 0.1),
    "Invalid transcript times",
  );
export const resultSchema = z.object({
  clips: z
    .array(
      z.object({
        title: z.string().min(1).max(150),
        start: z.number().nonnegative(),
        end: z.number().positive(),
        score: z.number().int().min(0).max(100),
        reason: z.string().max(1000),
        hook: z.string().max(300),
      }),
    )
    .min(1)
    .max(10),
});
export function parseAnalysis(
  content: string,
  source: Parts,
  min: number,
  max: number,
) {
  const parts = partRanges(source);
  const parsed = resultSchema.parse(
    JSON.parse(
      content.replace(/^\s*```(?:json)?\s*/, "").replace(/\s*```\s*$/, ""),
    ),
  );
  const clips = parsed.clips
    .filter((c) => c.end > c.start && c.end <= source.duration + 0.1)
    .map((c) => {
      const part = rangeAt(parts, (c.start + c.end) / 2);
      const start = Math.max(c.start, part.start);
      return { ...c, start, end: Math.min(c.end, part.end) };
    })
    .filter(
      (c) => c.end - c.start >= min - 0.1 && c.end - c.start <= max + 0.1,
    );
  if (!clips.length)
    throw new Error(
      "The model returned no clips within your requested duration. Try a wider duration range.",
    );
  return clips.filter(
    (c, i) =>
      clips.findIndex(
        (other) =>
          Math.abs(other.start - c.start) < 0.5 &&
          Math.abs(other.end - c.end) < 0.5,
      ) === i,
  );
}
