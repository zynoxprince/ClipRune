import { SECOND_SIZE } from "./caption-render";
import { HEADLINE_DEFAULTS } from "./overlay-render";
import { sizesIn, UPRIGHT } from "./text-sizes";
import type { Aspect, BrandPreset, VisualSettings } from "./types";

/** Every setting that makes up a "look", but not the crop or aspect ratio. */
type StyleKey =
  | "captionStyle"
  | "captionKeywords"
  | "captionEmoji"
  | "captionFont"
  | "captionCase"
  | "captionAnimation"
  | "captionWordLimit"
  | "captionOutline"
  | "captionColor"
  | "captionSecondSize"
  | "captionSecondColor"
  | "accent"
  | "captionPosition"
  | "fontSize"
  | "look"
  | "brightness"
  | "contrast"
  | "saturation"
  | "vignette"
  | "motion"
  | "progressBar"
  | "headlineStyle"
  | "headlinePosition"
  | "headlineSize"
  | "headlineSeconds";
export type StyleSettings = Required<Pick<VisualSettings, StyleKey>>;

/**
 * ClipRune's starting look with every setting spelled out. Templates build on
 * this, so choosing one never leaves pieces of the previous one behind.
 */
export const DEFAULT_STYLE: StyleSettings = {
  captionStyle: "pop",
  captionKeywords: false,
  captionEmoji: false,
  captionFont: "auto",
  captionCase: "auto",
  captionAnimation: "none",
  captionWordLimit: 0,
  captionOutline: 100,
  captionColor: "#ffffff",
  captionSecondSize: SECOND_SIZE,
  captionSecondColor: "text",
  accent: "#d4f77d",
  captionPosition: 76,
  fontSize: 6,
  look: "none",
  brightness: 100,
  contrast: 100,
  saturation: 100,
  vignette: 0,
  motion: "none",
  progressBar: "none",
  headlineStyle: HEADLINE_DEFAULTS.style,
  headlinePosition: HEADLINE_DEFAULTS.position,
  headlineSize: HEADLINE_DEFAULTS.size,
  headlineSeconds: HEADLINE_DEFAULTS.seconds,
};
export const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as StyleKey[];

/** A look under a name: one of ClipRune's, or one that somebody saved. */
export type Style = {
  id: string;
  name: string;
  description: string;
  style: Partial<VisualSettings>;
  /** The shape that its text sizes are made for. Old ones do not know theirs. */
  aspect?: Aspect;
};
export type StyleTemplate = Style & { style: StyleSettings; aspect: Aspect };
const template = (
  id: string,
  name: string,
  description: string,
  style: Partial<StyleSettings>,
): StyleTemplate => ({
  id,
  name,
  description,
  style: { ...DEFAULT_STYLE, ...style },
  aspect: UPRIGHT,
});
export const STYLE_TEMPLATES: readonly StyleTemplate[] = [
  template("classic", "Classic", "The ClipRune original", {}),
  template("bold", "Bold hook", "Big, fast captions with punch-in zooms", {
    captionStyle: "impact",
    captionFont: "anton",
    captionKeywords: true,
    captionAnimation: "pop",
    captionWordLimit: 4,
    accent: "#ffd166",
    captionPosition: 68,
    fontSize: 8,
    motion: "punch",
    headlineStyle: "accent",
    headlineSize: 6.5,
  }),
  template("podcast", "Podcast", "Spoken word highlighted, progress bar", {
    captionStyle: "highlight",
    captionFont: "montserrat",
    captionWordLimit: 5,
    captionPosition: 72,
    motion: "punch",
    progressBar: "bottom",
  }),
  template("cinema", "Cinematic", "Film color, soft edges, slow push", {
    captionStyle: "serif",
    captionFont: "playfair",
    captionAnimation: "fade",
    captionOutline: 60,
    accent: "#f3e3c3",
    captionPosition: 80,
    fontSize: 5.5,
    look: "cinema",
    vignette: 35,
    motion: "push",
    headlineStyle: "outline",
  }),
  template("neon", "Neon", "Glowing captions for night-time energy", {
    captionStyle: "glow",
    captionFont: "rubik",
    captionAnimation: "pop",
    captionWordLimit: 4,
    accent: "#e879f9",
    captionPosition: 70,
    fontSize: 7.5,
    look: "cool",
    contrast: 108,
    vignette: 45,
    motion: "push",
    headlineStyle: "accent",
  }),
  template("comic", "Comic", "One loud word at a time", {
    captionStyle: "wordpop",
    captionFont: "bangers",
    captionKeywords: true,
    captionEmoji: true,
    accent: "#ffd166",
    captionPosition: 66,
    fontSize: 8,
    look: "vivid",
    motion: "punch",
    headlineStyle: "accent",
  }),
  template("friendly", "Friendly", "Rounded, bright and easy to follow", {
    captionStyle: "karaoke",
    captionFont: "poppins",
    captionAnimation: "rise",
    captionWordLimit: 6,
    accent: "#ff8fab",
    captionPosition: 74,
    fontSize: 6.5,
    look: "bright",
  }),
  template("notebook", "Notebook", "Handwritten words that appear as spoken", {
    captionStyle: "typewriter",
    captionFont: "marker",
    captionCase: "typed",
    accent: "#ffe08a",
    captionPosition: 74,
    fontSize: 7,
    look: "golden",
    headlineStyle: "outline",
  }),
  template("minimal", "Minimal", "Small, calm captions. Nothing else", {
    captionStyle: "clean",
    captionFont: "poppins",
    captionOutline: 50,
    captionPosition: 84,
    fontSize: 4.5,
  }),
  template("retro", "Retro", "Faded film with tall poster type", {
    captionStyle: "clean",
    captionFont: "bebas",
    captionCase: "upper",
    captionAnimation: "fade",
    captionColor: "#ffe9b8",
    accent: "#ff7b54",
    captionKeywords: true,
    captionPosition: 78,
    fontSize: 7.5,
    look: "vintage",
    vignette: 30,
    headlineStyle: "outline",
  }),
  template("news", "Newsroom", "Headline stays up, boxed captions", {
    captionStyle: "boxed",
    captionFont: "montserrat",
    accent: "#ef4444",
    captionPosition: 82,
    fontSize: 5,
    contrast: 104,
    progressBar: "top",
    headlineStyle: "accent",
    headlineSeconds: 0,
    headlinePosition: 14,
  }),
  template("noir", "Noir", "High-contrast black and white", {
    captionStyle: "clean",
    captionFont: "anton",
    captionCase: "upper",
    captionAnimation: "rise",
    captionWordLimit: 5,
    accent: "#ffffff",
    captionPosition: 74,
    fontSize: 7,
    look: "noir",
    vignette: 40,
    motion: "push",
    headlineStyle: "banner",
  }),
];

/** What a style looks like in a shape. */
export const styleIn = (
  aspect: Aspect,
  { style, aspect: from = aspect }: Style,
): Partial<VisualSettings> => ({ ...style, ...sizesIn(aspect, style, from) });
/** A setting as it is now, also where nobody has touched it yet. */
const settingNow = (settings: VisualSettings, key: keyof VisualSettings) =>
  settings[key] ?? (DEFAULT_STYLE as Partial<VisualSettings>)[key];
/** Whether choosing a style would leave these settings as they are. */
export const hasStyle = (settings: VisualSettings, style: Style): boolean =>
  Object.entries(styleIn(settings.aspect, style)).every(
    ([key, value]) =>
      settingNow(settings, key as keyof VisualSettings) === value,
  );
/** The template these settings match exactly, if any. */
export const matchingTemplate = (
  settings: VisualSettings,
): StyleTemplate | undefined =>
  STYLE_TEMPLATES.find((template) => hasStyle(settings, template));

/** Settings a saved preset carries: the look plus the creator's own marks. */
const PRESET_KEYS = [
  ...STYLE_KEYS,
  "captionSpeakers",
  "captionNames",
  "handle",
  "handlePosition",
  "logo",
  "logoPosition",
  "logoSize",
  "logoOpacity",
  "waveStyle",
  "waveColor",
  "waveSize",
] as const;
export function presetFromSettings(
  settings: VisualSettings,
): Omit<BrandPreset, "id" | "name"> {
  const entries = PRESET_KEYS.map((key) => [
    key,
    settingNow(settings, key),
  ]).filter(([, value]) => value !== undefined);
  // The shape is not a part of a style, but tells what its text sizes mean.
  return { ...Object.fromEntries(entries), aspect: settings.aspect };
}
/**
 * Whether saving these settings would give this very style once more. A style
 * can lack something that they have by now, such as a logo.
 */
export function isSavedAs(settings: VisualSettings, style: Style): boolean {
  const now: Partial<VisualSettings> = presetFromSettings(settings);
  return (
    style.aspect === now.aspect &&
    PRESET_KEYS.every((key) => now[key] === style.style[key])
  );
}
/** Only what the preset stored: older ones hold four caption settings. */
export function settingsFromPreset(
  preset: BrandPreset,
): Partial<VisualSettings> {
  return Object.fromEntries(
    PRESET_KEYS.filter((key) => preset[key] !== undefined).map((key) => [
      key,
      preset[key],
    ]),
  );
}

const OWN = "own:";
/** What somebody saved, to be used like one of ClipRune's templates. */
export const ownStyle = (preset: BrandPreset): Style => ({
  id: `${OWN}${preset.id}`,
  name: preset.name,
  description: `Your style “${preset.name}”`,
  style: settingsFromPreset(preset),
  aspect: preset.aspect,
});
export const isOwnStyle = ({ id }: Pick<Style, "id">) => id.startsWith(OWN);
