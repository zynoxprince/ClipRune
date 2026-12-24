import { GUESS, languagesIn, type Said } from "./spoken-language";

/** Languages that captions can be translated into, with their codes. */
const CODES = {
  Arabic: "ar",
  Bengali: "bn",
  Bulgarian: "bg",
  Catalan: "ca",
  Chinese: "zh",
  "Chinese (Traditional)": "zh-Hant",
  Croatian: "hr",
  Czech: "cs",
  Danish: "da",
  Dutch: "nl",
  English: "en",
  Filipino: "fil",
  Finnish: "fi",
  French: "fr",
  German: "de",
  Greek: "el",
  Gujarati: "gu",
  Hebrew: "he",
  Hindi: "hi",
  Hinglish: "hi-Latn",
  Hungarian: "hu",
  Indonesian: "id",
  Italian: "it",
  Japanese: "ja",
  Kannada: "kn",
  Korean: "ko",
  Lithuanian: "lt",
  Malay: "ms",
  Malayalam: "ml",
  Marathi: "mr",
  Norwegian: "no",
  Persian: "fa",
  Polish: "pl",
  Portuguese: "pt",
  Punjabi: "pa",
  Romanian: "ro",
  Russian: "ru",
  Slovak: "sk",
  Slovenian: "sl",
  Spanish: "es",
  Swahili: "sw",
  Swedish: "sv",
  Tamil: "ta",
  Telugu: "te",
  Thai: "th",
  Turkish: "tr",
  Ukrainian: "uk",
  Urdu: "ur",
  Vietnamese: "vi",
} as const;
export type LanguageName = keyof typeof CODES;
/** Their names in the order of the alphabet. */
export const LANGUAGES = Object.keys(CODES) as [
  LanguageName,
  ...LanguageName[],
];
/** What browsers call a language. */
export const languageCode = (language: LanguageName): string => CODES[language];
/** Not everybody knows the name for Hindi in the letters of chats. */
export const languageLabel = (language: LanguageName): string =>
  language === "Hinglish" ? "Hinglish (Hindi in Latin letters)" : language;

/** Letters that tell a language, or the one that most people write with them. */
const LETTERS: readonly [RegExp, LanguageName][] = [
  // Only these have some letters among many that others write with, too.
  [/[ٹڈڑںےھ]/u, "Urdu"],
  [/[پچژگ]/u, "Persian"],
  [/[іїєґ]/iu, "Ukrainian"],
  [/ळ|(?<![\p{L}\p{M}])(?:आहे|आणि)(?![\p{L}\p{M}])/u, "Marathi"],
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, "Japanese"],
  [/\p{Script=Hangul}/u, "Korean"],
  [/\p{Script=Han}/u, "Chinese"],
  [/\p{Script=Arabic}/u, "Arabic"],
  [/\p{Script=Bengali}/u, "Bengali"],
  [/\p{Script=Cyrillic}/u, "Russian"],
  [/\p{Script=Devanagari}/u, "Hindi"],
  [/\p{Script=Greek}/u, "Greek"],
  [/\p{Script=Gujarati}/u, "Gujarati"],
  [/\p{Script=Gurmukhi}/u, "Punjabi"],
  [/\p{Script=Hebrew}/u, "Hebrew"],
  [/\p{Script=Kannada}/u, "Kannada"],
  [/\p{Script=Malayalam}/u, "Malayalam"],
  [/\p{Script=Tamil}/u, "Tamil"],
  [/\p{Script=Telugu}/u, "Telugu"],
  [/\p{Script=Thai}/u, "Thai"],
];
/** So many captions tell it as well as all of them. */
const SAMPLE = 200;
/** Many languages have words with Latin letters in between. */
const MOSTLY_OTHERS = 0.4;

const told = new WeakMap<Said, { language?: LanguageName }>();
/** What captions seem to be written in, as far as that can be told. */
export function languageOf(said: Said): LanguageName | undefined {
  let known = told.get(said);
  if (!known) told.set(said, (known = { language: tell(said) }));
  return known.language;
}
function tell(said: Said): LanguageName | undefined {
  const step = Math.max(1, Math.floor(said.length / SAMPLE));
  const text = said
    .filter((_, at) => at % step === 0)
    .map(({ text }) => text)
    .join(" ");
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  if (!letters) return;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (letters - latin >= letters * MOSTLY_OTHERS)
    return LETTERS.find(([own]) => own.test(text))?.[1];
  const languages = languagesIn(said);
  if (languages === GUESS) return;
  // Hindi has letters of its own, unless people write it like in a chat.
  if (languages[0] === "hi") return "Hinglish";
  return LANGUAGES.find((name) => CODES[name] === languages[0]);
}
