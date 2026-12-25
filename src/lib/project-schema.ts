import { z } from "zod";
import { LANGUAGES } from "./languages";
import type { Scene } from "./types";
import { CLIP_SPEED } from "./cuts";
import { EFFECTS } from "./effect-sounds";
import { PROJECT_LIMITS } from "./project-limits";
import { MAX_LOUDNESS_WINDOWS, SILENT } from "./loudness";
import {
  movementError,
  PART_ZOOM,
  SCENE_ZOOM,
  splitKeyframesError,
  scenesError,
} from "./split-view";
import { MAX_QUIET_RANGES } from "./quiet";
import { LEVELS_PER_SECOND } from "./sound-levels";
import { HAPPENINGS } from "./sound-settings";
import { TEXT_SIZE } from "./text-overlays";

const seconds = z.number().finite().nonnegative();
/** So long is the only file that has it. */
const addedSound = z.object({ bytes: z.number().int().positive() });
const speaker = z
  .number()
  .int()
  .min(0)
  .max(PROJECT_LIMITS.speakers - 1);
const cue = z
  .object({
    id: z.string(),
    start: seconds,
    end: seconds,
    text: z.string().max(PROJECT_LIMITS.captionCharacters),
    speaker: speaker.optional(),
    keywords: z.array(z.string().max(60)).max(4).optional(),
    emoji: z.string().max(16).optional(),
    translated: z
      .partialRecord(
        z.enum(LANGUAGES),
        z.string().min(1).max(PROJECT_LIMITS.captionCharacters),
      )
      .optional(),
  })
  .refine((c) => c.end > c.start);
const word = z
  .object({
    text: z.string().max(100),
    start: seconds,
    end: seconds,
    speaker: speaker.optional(),
  })
  .refine((w) => w.end >= w.start);
const broll = z
  .object({
    id: z.string().max(80),
    start: seconds,
    end: seconds,
    prompt: z.string().max(600),
    own: z.boolean().optional(),
    fit: z.enum(["cover", "contain", "half"]).optional(),
    x: z.number().min(0).max(100).optional(),
    y: z.number().min(0).max(100).optional(),
    film: z
      .object({
        seconds: seconds.positive().max(PROJECT_LIMITS.filmSeconds),
        from: seconds.optional(),
        volume: z.number().min(0).max(100).optional(),
      })
      .refine(({ seconds, from = 0 }) => from < seconds)
      .optional(),
  })
  .refine((b) => b.end > b.start);
const bleep = z
  .object({
    id: z.string().max(80),
    start: seconds,
    end: seconds,
    of: z.tuple([seconds, seconds]).optional(),
    text: z.string().max(PROJECT_LIMITS.bleepTextCharacters).optional(),
    off: z.literal(true).optional(),
  })
  .refine((b) => b.end > b.start && (!b.of || b.of[1] >= b.of[0]));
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
const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i);
const percent = z.number().min(0).max(100);
const partZoom = z.number().min(PART_ZOOM.min).max(PART_ZOOM.max);
const splitPart = z.object({
  x: percent,
  y: percent,
  zoom: partZoom.optional(),
});
const splitKeyframes = z
  .array(
    z.object({
      time: seconds,
      parts: z.tuple([splitPart]).or(z.tuple([splitPart, splitPart])),
    }),
  )
  .max(PROJECT_LIMITS.cropKeyframes)
  .refine(
    (track) => !splitKeyframesError(track, Infinity),
    "The changes of a split screen must be in their order",
  );
/** How the view looks that a scene is about. */
const ownLook = {
  zoom: z.number().min(SCENE_ZOOM.min).max(SCENE_ZOOM.max).optional(),
  points: cropKeyframes.optional(),
  follows: z.boolean().optional(),
};
const scenes = <T extends z.ZodType<Scene>>(scene: T) =>
  z
    .array(scene)
    .max(PROJECT_LIMITS.scenesPerClip)
    .refine(
      (scenes) => !scenesError(scenes, Number.MAX_VALUE),
      "The moments at which something else is seen must be in their order",
    );
const view = z.literal(0).or(z.literal(1));
const splitScenes = scenes(
  z.object({
    time: seconds,
    only: view.optional(),
    closer: view.optional(),
    ...ownLook,
  }),
);
const cropScenes = scenes(
  z.object({ time: seconds, only: z.literal(0).optional(), ...ownLook }),
);
const panelShape = z.number().min(0).max(10).or(z.literal("frame"));
const auto = z.literal("auto");
const corner = z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]);
const captionFont = z.enum([
  "auto",
  "anton",
  "bebas",
  "montserrat",
  "poppins",
  "rubik",
  "bangers",
  "luckiest",
  "marker",
  "playfair",
]);
const PICTURE = /^(data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2})?$/;
const picture = (characters: number) =>
  z.string().max(characters).regex(PICTURE);
/** Music or a sound that somebody has on their device. */
const ownFile = z.object({
  id: z.string().min(1).max(80),
  name: z.string().max(PROJECT_LIMITS.musicNameCharacters),
});
// New fields must stay optional and without defaults: older projects and
// backups have to round-trip byte for byte.
const visualSchema = z.object({
  aspect: z.enum(["9:16", "1:1", "16:9", "4:5"]),
  captionStyle: z.enum([
    "pop",
    "clean",
    "boxed",
    "serif",
    "karaoke",
    "highlight",
    "impact",
    "wordpop",
    "glow",
    "typewriter",
    "none",
  ]),
  captionKeywords: z.boolean().optional(),
  captionEmoji: z.boolean().optional(),
  captionFont: captionFont.optional(),
  captionCase: z.enum(["auto", "typed", "upper", "lower"]).optional(),
  captionAnimation: z.enum(["none", "pop", "fade", "rise"]).optional(),
  captionWordLimit: z.number().int().min(0).max(8).optional(),
  captionOutline: z.number().min(0).max(200).optional(),
  captionColor: hexColor.optional(),
  captionSpeakers: z.boolean().optional(),
  captionNames: z.boolean().optional(),
  captionLanguage: z.enum(["original", ...LANGUAGES]).optional(),
  captionSecond: z.enum(["none", "original", ...LANGUAGES]).optional(),
  captionSecondSize: z.number().min(20).max(100).optional(),
  captionSecondColor: hexColor.or(z.enum(["text", "accent"])).optional(),
  accent: hexColor,
  captionPosition: z.number().min(10).max(90),
  fontSize: z.number().min(3).max(12),
  cropX: percent,
  cropY: percent.optional(),
  cropZoom: z.number().min(100).max(300).optional(),
  splitX: percent.optional(),
  splitY: percent.optional(),
  splitX2: percent.optional(),
  splitY2: percent.optional(),
  splitZoom: partZoom.optional(),
  splitZoom2: partZoom.optional(),
  splitShape: panelShape.optional(),
  splitShape2: panelShape.optional(),
  splitCorner: corner.optional(),
  splitCornerSize: z.number().min(20).max(60).optional(),
  splitCornerShape: z.enum(["square", "circle"]).optional(),
  splitKeyframes: splitKeyframes.optional(),
  splitScenes: splitScenes.optional(),
  splitChange: z.enum(["glide", "cut"]).optional(),
  cropKeyframes: cropKeyframes.optional(),
  cropScenes: cropScenes.optional(),
  frameMode: z.enum(["fill", "fit", "split", "card"]).optional(),
  frameBackground: z.enum(["blur", "solid"]).optional(),
  backgroundColor: hexColor.optional(),
  cardShape: z.enum(["source", "9:16", "1:1", "16:9", "4:5"]).optional(),
  cardSize: z.number().min(40).max(200).or(auto).optional(),
  cardPosition: percent.or(auto).optional(),
  look: z
    .enum([
      "none",
      "vivid",
      "bright",
      "golden",
      "cool",
      "cinema",
      "vintage",
      "mono",
      "noir",
    ])
    .optional(),
  brightness: z.number().min(50).max(150).optional(),
  contrast: z.number().min(50).max(150).optional(),
  saturation: z.number().min(0).max(200).optional(),
  vignette: percent.optional(),
  behindPeople: z
    .enum(["keep", "blur", "dark", "mono", "color", "picture"])
    .optional(),
  behindStrength: percent.optional(),
  behindColor: hexColor.or(z.literal("accent")).optional(),
  behindPicture: picture(PROJECT_LIMITS.artworkCharacters).optional(),
  behindAlways: z.boolean().optional(),
  motion: z.enum(["none", "push", "punch"]).optional(),
  transition: z.enum(["none", "flash", "fade", "zoom", "slide"]).optional(),
  progressBar: z.enum(["none", "top", "bottom"]).optional(),
  waveStyle: z
    .enum(["auto", "none", "bars", "memo", "ribbon", "blocks"])
    .optional(),
  waveColor: hexColor.or(z.literal("accent")).optional(),
  waveSize: z.number().min(4).max(40).optional(),
  wavePosition: percent.or(auto).optional(),
  headlineStyle: z.enum(["banner", "accent", "outline"]).optional(),
  headlinePosition: z.number().min(5).max(90).optional(),
  headlineSize: z.number().min(3).max(12).optional(),
  headlineSeconds: z.number().min(0).max(60).optional(),
  handle: z.string().max(PROJECT_LIMITS.handleCharacters).optional(),
  handlePosition: corner.optional(),
  logo: picture(PROJECT_LIMITS.logoCharacters).optional(),
  logoPosition: corner.optional(),
  logoSize: z.number().min(5).max(50).optional(),
  logoOpacity: percent.optional(),
  volume: z.number().min(0).max(200).optional(),
  evenLoudness: z.boolean().optional(),
  mono: z.boolean().optional(),
  noise: z.enum(["keep", "reduce", "remove"]).optional(),
  fadeIn: z.number().min(0).max(10).optional(),
  fadeOut: z.number().min(0).max(10).optional(),
  music: ownFile.nullable().optional(),
  musicVolume: percent.optional(),
  musicDucking: percent.optional(),
  musicStart: seconds.max(86400).optional(),
  soundFor: z.array(z.enum(HAPPENINGS)).max(HAPPENINGS.length).optional(),
  soundVolume: percent.optional(),
  bleep: z.enum(["keep", "strong", "all"]).optional(),
  bleepList: z
    .array(z.string().max(PROJECT_LIMITS.bleepWordCharacters))
    .max(PROJECT_LIMITS.bleepWords)
    .optional(),
  bleepSound: z.enum(["beep", "silence"]).optional(),
  bleepShown: z.boolean().optional(),
});
const text = z
  .object({
    id: z.string().max(80),
    start: seconds,
    end: seconds,
    text: z.string().max(PROJECT_LIMITS.textCharacters),
    x: percent,
    y: percent,
    size: z.number().min(TEXT_SIZE.min).max(TEXT_SIZE.sticker),
    style: z.enum(["box", "outline", "shadow"]),
    color: hexColor.or(z.literal("accent")),
    font: captionFont.optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    angle: z.number().min(-180).max(180).optional(),
    animation: z.enum(["none", "pop", "fade", "rise", "type"]).optional(),
    behind: z.literal(true).optional(),
  })
  .refine((t) => t.end > t.start);
const sound = z.object({
  id: z.string().max(80),
  time: seconds,
  sound: z.enum(EFFECTS.map(({ id }) => id)).or(ownFile),
  volume: z.number().min(0).max(200).optional(),
  seconds: z.number().positive().max(60).optional(),
});
const postCopy = z.object({
  title: z.string().max(PROJECT_LIMITS.postTitleCharacters),
  caption: z.string().max(PROJECT_LIMITS.postCaptionCharacters),
  hashtags: z
    .array(z.string().max(PROJECT_LIMITS.hashtagCharacters))
    .max(PROJECT_LIMITS.hashtags),
});
const clipWords = z.object({
  headline: z.string().min(1).max(PROJECT_LIMITS.headlineCharacters).optional(),
  texts: z
    .record(
      z.string().max(80),
      z.string().min(1).max(PROJECT_LIMITS.textCharacters),
    )
    .refine((texts) => Object.keys(texts).length <= PROJECT_LIMITS.textsPerClip)
    .optional(),
  post: postCopy.partial().optional(),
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
    speed: z.number().min(CLIP_SPEED.min).max(CLIP_SPEED.max).optional(),
    appearance: visualSchema.partial().optional(),
    headline: z.string().max(PROJECT_LIMITS.headlineCharacters).optional(),
    texts: z.array(text).max(PROJECT_LIMITS.textsPerClip).optional(),
    sounds: z.array(sound).max(PROJECT_LIMITS.soundsPerClip).optional(),
    post: postCopy.optional(),
    translated: z.partialRecord(z.enum(LANGUAGES), clipWords).optional(),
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
    unwritten: z
      .array(
        z
          .object({ start: seconds, end: seconds })
          .refine(({ start, end }) => end > start),
      )
      .max(PROJECT_LIMITS.unwritten)
      .optional(),
    voiceOver: addedSound.optional(),
    separateSound: addedSound.optional(),
    speakers: z
      .array(
        z.object({
          name: z.string().max(PROJECT_LIMITS.speakerNameCharacters).optional(),
          color: hexColor.optional(),
        }),
      )
      .max(PROJECT_LIMITS.speakers)
      .optional(),
    script: z.string().max(PROJECT_LIMITS.scriptCharacters).optional(),
    chapters: z
      .array(
        z.object({
          id: z.string(),
          time: seconds,
          title: z.string().max(PROJECT_LIMITS.chapterTitleCharacters),
        }),
      )
      .max(PROJECT_LIMITS.chapters)
      .optional(),
    broll: z.array(broll).max(PROJECT_LIMITS.broll).optional(),
    bleeps: z.array(bleep).max(PROJECT_LIMITS.bleeps).optional(),
    clips: z.array(clip).max(PROJECT_LIMITS.clips),
    ...visualSchema.shape,
    demo: z.boolean().optional(),
    audioOnly: z.boolean().optional(),
    artwork: picture(PROJECT_LIMITS.artworkCharacters).optional(),
    screenOnly: z.boolean().optional(),
    parts: z
      .array(
        z.object({
          name: z.string().max(PROJECT_LIMITS.fileNameCharacters),
          start: seconds,
          speechless: z.literal(true).optional(),
        }),
      )
      .min(2)
      .max(PROJECT_LIMITS.parts)
      .optional(),
    cameraAt: z.number().min(0.1).max(0.9).optional(),
    waveform: z
      .object({
        peaks: z.array(z.number().min(0).max(1)).min(1).max(4096),
        duration: z.number().positive().max(86400),
        quiet: z
          .array(z.tuple([seconds, seconds]).refine(([from, to]) => to > from))
          .max(MAX_QUIET_RANGES)
          .optional(),
        loudness: z
          .array(z.number().int().min(0).max(SILENT))
          .min(1)
          .max(MAX_LOUDNESS_WINDOWS)
          .optional(),
        levels: z
          .string()
          .max(86400 * LEVELS_PER_SECOND + 1)
          .regex(/^[A-Za-z0-9+/]+$/)
          .optional(),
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
            source: z.array(cue).min(1).max(PROJECT_LIMITS.translationCaptions),
            translated: z
              .array(
                z.object({
                  id: z.string(),
                  text: z
                    .string()
                    .trim()
                    .min(1)
                    .max(PROJECT_LIMITS.translatedCharacters),
                }),
              )
              .max(PROJECT_LIMITS.translationCaptions),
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
                (c) =>
                  c.text.trim().length > 0 &&
                  c.text.length <= PROJECT_LIMITS.translatedCharacters,
              ) &&
              r.source.reduce((n, c) => n + c.text.length, 0) <=
                PROJECT_LIMITS.translationCharacters,
            "Invalid translation history",
          ),
      )
      .max(PROJECT_LIMITS.translationRuns)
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
      (p.chapters ?? []).every(({ time }) => time <= p.duration + 0.1) &&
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
      !movementError(p, p.duration) &&
      [p, ...(p.analyses ?? [])].every(({ clips }) =>
        clips.every((c) => !movementError(c.appearance, p.duration)),
      ),
    "Focus points must be within the source video",
  )
  .refine(
    ({ parts = [], duration }) =>
      parts.every(
        ({ start }, index) =>
          start < duration &&
          (index ? start > parts[index - 1].start : start === 0),
      ),
    "The parts of the source must follow each other",
  );
