import { z } from "zod";
import { LANGUAGES } from "./translation";
import { PROJECT_LIMITS } from "./project-limits";
import { cropKeyframesError } from "./crop-motion";

const seconds = z.number().finite().nonnegative();
const cue = z
  .object({
    id: z.string(),
    start: seconds,
    end: seconds,
    text: z.string().max(PROJECT_LIMITS.captionCharacters),
    speaker: z.number().int().min(0).max(99).optional(),
    keywords: z.array(z.string().max(60)).max(4).optional(),
    emoji: z.string().max(16).optional(),
  })
  .refine((c) => c.end > c.start);
const word = z
  .object({
    text: z.string().max(100),
    start: seconds,
    end: seconds,
    speaker: z.number().int().min(0).max(99).optional(),
  })
  .refine((w) => w.end >= w.start);
const broll = z
  .object({
    id: z.string().max(80),
    start: seconds,
    end: seconds,
    prompt: z.string().max(600),
  })
  .refine((b) => b.end > b.start);
const cut = z
  .object({
    start: seconds,
    end: seconds,
    kind: z.enum(["filler", "pause", "manual"]),
  })
  .refine((c) => c.end > c.start);
const cropKeyframes = z
  .array(
    z.object({
      time: seconds,
      x: z.number().finite().min(0).max(100),
      y: z.number().finite().min(0).max(100),
    }),
  )
  .max(PROJECT_LIMITS.cropKeyframes)
  .refine(
    (points) =>
      points.every(
        (point, index) => index === 0 || point.time > points[index - 1].time,
      ),
    "Focus point times must be unique and in increasing order",
  );
const visualSchema = z.object({
  aspect: z.enum(["9:16", "1:1", "16:9", "4:5"]),
  captionStyle: z.enum([
    "pop",
    "clean",
    "boxed",
    "serif",
    "karaoke",
    "impact",
    "wordpop",
    "none",
  ]),
  captionKeywords: z.boolean().optional(),
  captionEmoji: z.boolean().optional(),
  accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  captionPosition: z.number().min(10).max(90),
  fontSize: z.number().min(3).max(12),
  cropX: z.number().min(0).max(100),
  cropY: z.number().min(0).max(100).optional(),
  cropKeyframes: cropKeyframes.optional(),
  frameMode: z.enum(["fill", "fit"]).optional(),
  frameBackground: z.enum(["blur", "solid"]).optional(),
  backgroundColor: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
});
const clip = z
  .object({
    id: z.string(),
    title: z.string().max(PROJECT_LIMITS.clipTitleCharacters),
    start: seconds,
    end: seconds,
    score: z.number().min(0).max(100).optional(),
    reason: z.string().optional(),
    hook: z.string().optional(),
    cuts: z.array(cut).max(PROJECT_LIMITS.cutsPerClip).optional(),
    tighten: z
      .object({
        fillers: z.boolean(),
        pauses: z.boolean(),
        maxPause: z.number().min(0.2).max(3),
      })
      .optional(),
    appearance: visualSchema.partial().optional(),
  })
  .refine((c) => c.end > c.start);
export const projectSchema = z
  .object({
    id: z.string(),
    name: z.string().max(PROJECT_LIMITS.projectNameCharacters),
    createdAt: seconds,
    updatedAt: seconds,
    duration: z.number().positive().max(86400),
    fileName: z.string(),
    width: z.number().positive(),
    height: z.number().positive(),
    cues: z.array(cue).max(PROJECT_LIMITS.cues),
    words: z.array(word).max(PROJECT_LIMITS.words).optional(),
    broll: z.array(broll).max(PROJECT_LIMITS.broll).optional(),
    clips: z.array(clip).max(PROJECT_LIMITS.clips),
    ...visualSchema.shape,
    demo: z.boolean().optional(),
    waveform: z
      .object({
        peaks: z.array(z.number().min(0).max(1)).min(1).max(4096),
        duration: z.number().positive().max(86400),
      })
      .optional(),
    translations: z
      .array(
        z
          .object({
            id: z.string(),
            createdAt: seconds,
            model: z.string().max(150),
            language: z.enum(LANGUAGES),
            source: z.array(cue).min(1).max(500),
            translated: z
              .array(
                z.object({
                  id: z.string(),
                  text: z.string().trim().min(1).max(4000),
                }),
              )
              .max(500),
            status: z.enum(["pending", "complete", "error", "cancelled"]),
            error: z.string().optional(),
            cost: seconds.optional(),
          })
          .refine(
            (r) =>
              new Set(r.source.map((c) => c.id)).size === r.source.length &&
              new Set(r.translated.map((c) => c.id)).size ===
                r.translated.length &&
              r.translated.every((c) => r.source.some((s) => s.id === c.id)) &&
              r.source.every(
                (c) => c.text.trim().length > 0 && c.text.length <= 4000,
              ) &&
              r.source.reduce((n, c) => n + c.text.length, 0) <= 50000,
            "Invalid translation history",
          ),
      )
      .max(10)
      .optional(),
    analyses: z
      .array(
        z.object({
          id: z.string(),
          createdAt: seconds,
          model: z.string().max(150),
          status: z.enum(["pending", "complete", "error", "cancelled"]),
          focus: z.string().max(1000),
          minDuration: seconds,
          maxDuration: seconds,
          count: z.number().int().min(1).max(10),
          clips: z.array(clip).max(10),
          error: z.string().optional(),
          usage: z
            .object({
              promptTokens: seconds.optional(),
              completionTokens: seconds.optional(),
              cost: seconds.optional(),
            })
            .optional(),
        }),
      )
      .max(PROJECT_LIMITS.analysisRuns)
      .optional(),
  })
  .refine(
    (p) =>
      p.cues.every((c) => c.end <= p.duration + 0.1) &&
      p.clips.every((c) => c.end <= p.duration + 0.1) &&
      (p.analyses ?? []).every((run) =>
        run.clips.every((c) => c.end <= p.duration + 0.1),
      ) &&
      (p.translations ?? []).every((run) =>
        run.source.every((c) => c.end <= p.duration + 0.1),
      ),
    "Timestamps exceed video duration",
  )
  .refine(
    (p) =>
      !cropKeyframesError(p.cropKeyframes, p.duration) &&
      p.clips.every(
        (c) => !cropKeyframesError(c.appearance?.cropKeyframes, p.duration),
      ) &&
      (p.analyses ?? []).every((run) =>
        run.clips.every(
          (c) => !cropKeyframesError(c.appearance?.cropKeyframes, p.duration),
        ),
      ),
    "Focus points must be within the source video",
  );
