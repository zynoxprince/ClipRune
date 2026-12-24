import type { CaptionFont, Clip, Project } from "./types";

type FontFace = {
  id: Exclude<CaptionFont, "auto">;
  name: string;
  family: string;
  weight: number;
  /** Compensates for families that look larger or smaller at the same size. */
  scale: number;
};
/** Self-hosted faces declared in globals.css; nothing is fetched until used. */
export const CAPTION_FONTS: readonly FontFace[] = [
  { id: "anton", name: "Anton", family: "Anton", weight: 400, scale: 1.08 },
  {
    id: "bebas",
    name: "Bebas Neue",
    family: "Bebas Neue",
    weight: 400,
    scale: 1.2,
  },
  {
    id: "montserrat",
    name: "Montserrat",
    family: "Montserrat Variable",
    weight: 900,
    scale: 0.96,
  },
  {
    id: "poppins",
    name: "Poppins",
    family: "Poppins",
    weight: 800,
    scale: 0.96,
  },
  {
    id: "rubik",
    name: "Rubik",
    family: "Rubik Variable",
    weight: 800,
    scale: 1,
  },
  {
    id: "bangers",
    name: "Bangers",
    family: "Bangers",
    weight: 400,
    scale: 1.14,
  },
  {
    id: "luckiest",
    name: "Luckiest Guy",
    family: "Luckiest Guy",
    weight: 400,
    scale: 1,
  },
  {
    id: "marker",
    name: "Permanent Marker",
    family: "Permanent Marker",
    weight: 400,
    scale: 1,
  },
  {
    id: "playfair",
    name: "Playfair Display",
    family: "Playfair Display Variable",
    weight: 800,
    scale: 1.04,
  },
];
export function captionFontFace(id: CaptionFont | undefined) {
  return CAPTION_FONTS.find((font) => font.id === id);
}
/** Canvas font string for a chosen face, or undefined for the style's own. */
export function captionFontSpec(
  id: CaptionFont | undefined,
  size: number,
): string | undefined {
  const font = captionFontFace(id);
  return (
    font &&
    `${font.weight} ${size * font.scale}px "${font.family}", Arial, sans-serif`
  );
}

/** Every distinct character a clip can draw, so only needed subsets load. */
export function captionFontText(
  project: Pick<Project, "captionNames" | "cues" | "handle" | "speakers">,
  clip?: Pick<Clip, "start" | "end" | "headline" | "translated">,
): string {
  const characters = new Set<string>();
  const add = (text: string | undefined) => {
    for (const character of text ?? "") characters.add(character);
  };
  for (const { start, end, text, translated } of project.cues)
    if (!clip || (end > clip.start && start < clip.end))
      // Whichever language is chosen next, it can be seen at once.
      [text, ...Object.values(translated ?? {})].forEach(add);
  add(clip?.headline);
  for (const { headline } of Object.values(clip?.translated ?? {}))
    add(headline);
  add(project.handle);
  if (project.captionNames)
    for (const { name } of project.speakers ?? []) add(name);
  const text = [...characters].join("");
  // Uppercase styles draw letters that never appear in the transcript itself.
  return text + text.toUpperCase() + text.toLowerCase();
}

/** A font that a clip is drawn with, and the letters that are drawn in it. */
export type NeededFont = [font: CaptionFont, letters: string];
/** Every font of a clip that has to be loaded before it can be drawn. */
export function neededFonts(
  project: Pick<
    Project,
    "captionFont" | "captionNames" | "cues" | "handle" | "speakers"
  >,
  clip?: Pick<Clip, "start" | "end" | "headline" | "texts" | "translated">,
): NeededFont[] {
  const { captionFont = "auto" } = project;
  const needed = new Map<CaptionFont, string>();
  if (captionFontFace(captionFont))
    needed.set(captionFont, captionFontText(project, clip));
  const languages = Object.values(clip?.translated ?? {});
  for (const { id, font = captionFont, text } of clip?.texts ?? [])
    if (captionFontFace(font))
      needed.set(
        font,
        [
          needed.get(font),
          text,
          ...languages.map(({ texts }) => texts?.[id]),
        ].join(""),
      );
  return [...needed];
}
export const loadFonts = async (fonts: readonly NeededFont[]) => {
  await Promise.all(
    fonts.map(([font, letters]) => loadCaptionFont(font, letters)),
  );
};

/**
 * Load a caption face before drawing with it: a canvas never waits for fonts
 * and would silently paint a fallback. Resolves at once for system fonts.
 */
export async function loadCaptionFont(
  id: CaptionFont | undefined,
  text: string,
): Promise<void> {
  const font = captionFontFace(id);
  if (!font || typeof document === "undefined" || !document.fonts) return;
  const spec = `${font.weight} 40px "${font.family}"`;
  const sample = text || "Aa";
  if (document.fonts.check(spec, sample)) return;
  try {
    await document.fonts.load(spec, sample);
  } catch {
    throw new Error(
      `The ${font.name} caption font could not be loaded. Check your connection, or choose another caption font.`,
    );
  }
}
