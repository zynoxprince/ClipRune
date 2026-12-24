import { z } from "zod";
import type { Broll, Cue } from "./types";
import { uid } from "./types";
import { reach } from "./connection";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_IMAGE_QUALITY,
  getImageModel,
  type ImageQuality,
} from "./ai-models";

/** Default image model; users can switch to another one in AI settings. */
export const BROLL_IMAGE_MODEL = DEFAULT_IMAGE_MODEL;
export const MAX_BROLL_PER_PLAN = 4;
export const MIN_BROLL_SECONDS = 1.5;
export const MAX_BROLL_SECONDS = 5;
const FADE = 0.2;
const ZOOM = 0.07;
const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const IMAGES_ENDPOINT = "https://openrouter.ai/api/v1/images";

const planSchema = z.object({
  moments: z
    .array(
      z.object({
        start: z.number().finite(),
        end: z.number().finite(),
        prompt: z.string().trim().min(8).max(400),
      }),
    )
    .max(12),
});

/**
 * Keep moments inside the clip, within the allowed length, apart from each
 * other and away from the opening hook and closing line.
 */
export function validateMoments(
  raw: unknown,
  range: { start: number; end: number },
  limit = MAX_BROLL_PER_PLAN,
): Broll[] {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) return [];
  const edge = 1.5;
  const lo = range.start + (range.end - range.start > 12 ? edge : 0);
  const hi = range.end - (range.end - range.start > 12 ? edge : 0);
  const chosen: Broll[] = [];
  for (const moment of [...parsed.data.moments].sort(
    (a, b) => a.start - b.start,
  )) {
    const start = Math.max(lo, moment.start);
    const end = Math.min(hi, Math.max(moment.end, start + MIN_BROLL_SECONDS));
    const length = Math.min(MAX_BROLL_SECONDS, end - start);
    if (length < MIN_BROLL_SECONDS - 1e-6) continue;
    const last = chosen[chosen.length - 1];
    if (last && start < last.end + 1) continue;
    chosen.push({
      id: uid(),
      start,
      end: start + length,
      prompt: moment.prompt,
    });
    if (chosen.length >= limit) break;
  }
  return chosen;
}

const fail = (status: number, what: string) => {
  if (status === 401 || status === 403)
    return new Error("OpenRouter rejected your API key. Check AI settings.");
  if (status === 402)
    return new Error(
      "OpenRouter needs more credit for this request. Image models require at least $1.00 of balance.",
    );
  if (status === 429)
    return new Error("OpenRouter is rate limiting this key. Try again soon.");
  return new Error(`${what} failed (${status}).`);
};

/** Ask the chat model where cutaway pictures would help, and what to show. */
export async function planBroll({
  cues,
  range,
  key,
  model,
  signal,
  fetchImpl = fetch,
}: {
  cues: readonly Cue[];
  range: { start: number; end: number };
  key: string;
  model: string;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<Broll[]> {
  const inside = cues.filter(
    (cue) => cue.end > range.start && cue.start < range.end,
  );
  if (!inside.length) return [];
  const transcript = inside
    .map((cue) => `[${cue.start.toFixed(1)}-${cue.end.toFixed(1)}] ${cue.text}`)
    .join("\n");
  const answer = fetchImpl(ENDPOINT, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "X-Title": "ClipRune",
    },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `You plan B-roll cutaways for a short vertical video. Choose up to ${MAX_BROLL_PER_PLAN} moments where the speaker describes something concrete and visual (an object, place, action, or vivid metaphor). Each moment lasts ${MIN_BROLL_SECONDS} to ${MAX_BROLL_SECONDS} seconds and must lie inside the clip, using the caption times given. Skip the opening hook and the closing line, and never overlap moments. For each, write one image prompt: a photorealistic, cinematic stock-footage style still, vertical, with a clear subject. No text, captions or logos, and no recognizable real people. Reply with JSON only: {"moments":[{"start":12.0,"end":15.0,"prompt":"..."}]}. If nothing is visual, return {"moments":[]}.`,
        },
        {
          role: "user",
          content: `Clip runs from ${range.start.toFixed(1)}s to ${range.end.toFixed(1)}s.\n\n${transcript}`,
        },
      ],
    }),
  });
  const response = await reach(answer, "OpenRouter");
  if (!response.ok) throw fail(response.status, "Planning B-roll");
  const body = await response.json().catch(() => null);
  const content = body?.choices?.[0]?.message?.content;
  let json: unknown = null;
  try {
    json = typeof content === "string" ? JSON.parse(content) : null;
  } catch {
    const match = typeof content === "string" && content.match(/\{[\s\S]*\}/);
    try {
      json = match ? JSON.parse(match[0]) : null;
    } catch {
      json = null;
    }
  }
  return validateMoments(json, range);
}

/** Decode a `data:` URL into a Blob without fetching anything. */
export function dataUrlToBlob(url: string): Blob {
  const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url);
  if (!match) throw new Error("The image came back in an unexpected format.");
  const [, type, base64, data] = match;
  if (!type.startsWith("image/"))
    throw new Error("The model returned something other than an image.");
  const binary = base64 ? atob(data) : decodeURIComponent(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Generate one vertical image through OpenRouter's image generation API. */
export async function generateBrollImage({
  prompt,
  key,
  model = BROLL_IMAGE_MODEL,
  quality = DEFAULT_IMAGE_QUALITY,
  signal,
  fetchImpl = fetch,
}: {
  prompt: string;
  key: string;
  model?: string;
  /** Sent only to models with a quality setting; others ignore it. */
  quality?: ImageQuality;
  signal: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<Blob> {
  const answer = fetchImpl(IMAGES_ENDPOINT, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "X-Title": "ClipRune",
    },
    body: JSON.stringify({
      model,
      prompt: `${prompt}\n\nPhotorealistic, cinematic, vertical 9:16. No text, captions, watermarks or logos.`,
      n: 1,
      aspect_ratio: "9:16",
      ...(getImageModel(model).id === model && getImageModel(model).quality
        ? { quality }
        : {}),
    }),
  });
  const response = await reach(answer, "OpenRouter");
  if (!response.ok) throw fail(response.status, "Generating the image");
  const body = await response.json().catch(() => null);
  const image = body?.data?.[0];
  const data = image?.b64_json;
  if (typeof data !== "string" || !data)
    throw new Error(
      "The model did not return an image. Try another image model or rephrase the prompt.",
    );
  const type =
    typeof image.media_type === "string" ? image.media_type : "image/png";
  return dataUrlToBlob(`data:${type};base64,${data}`);
}

/** 0 to 1 opacity with short fades at both ends. */
export function brollAlpha(item: Pick<Broll, "start" | "end">, time: number) {
  if (time < item.start || time >= item.end) return 0;
  const fade = Math.min(FADE, (item.end - item.start) / 3);
  return Math.max(
    0,
    Math.min(1, (time - item.start) / fade, (item.end - time) / fade),
  );
}
/** Slow push-in over a picture. Videos move by themselves. */
export function brollScale(
  item: Pick<Broll, "start" | "end" | "film">,
  time: number,
) {
  if (item.film) return 1;
  const progress = Math.min(
    1,
    Math.max(0, (time - item.start) / (item.end - item.start)),
  );
  return 1 + ZOOM * progress;
}
export const activeBroll = (
  items: readonly Broll[] | undefined,
  time: number,
) => items?.find((item) => time >= item.start && time < item.end);
