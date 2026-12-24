import { bareWord } from "./sentences";
import { GUESS, type Language } from "./spoken-language";

/**
 * Tells the sounds of somebody who is thinking from words. Most of them are
 * nothing else anywhere, but "um" is a word in German and in Portuguese, "er"
 * in Dutch and in Danish, and "eh" in French. Nobody wants to lose those.
 */

/** Sounds that are a word in no language, in the letters of any of them. */
const ALWAYS = new RegExp(
  `^(?:${[
    // Uh, uhm, umm, erm, hm, mmm, ehm, euh, äh, öhm and øh.
    ...["u+h+m*", "um{2,}", "er+m+", "h+m+", "m{2,}"],
    ...["e+h+m+", "e+u+h+m*", "[äöøæ]+h+m*"],
    ...["э+м*", "м{2,}", "[гх]м+"],
    // With two of them it is "nations" in Arabic, and "Om" has a long vowel.
    ...["[اأإآه]?م{3,}", "[اأإآ]{3,}", "[अउह]म(?:्म)+", "[अउ][ंम]", "[अउ]ह"],
    ...[
      "え+ー+っ?と?ー*",
      "え[えっ]+とー*",
      "[あそ]のー+",
      "うー+ん?ー*",
      "んー+",
    ],
    ...["으*음+", "흐*흠+", "呃+"],
  ].join("|")})$`,
  "u",
);
/** Sounds that are words elsewhere. */
const SOMETIMES: Partial<Record<Language, RegExp>> = {
  en: /^(?:um|er)$/u,
  es: /^e+h+$/u,
  fr: /^(?:h+e+u+|h+u+m+)$/u,
  de: /^ä+m+$/u,
  pt: /^(?:[eé]+h+|h?ã+h*n?|a+h+n|h+u+m+)$/u,
  it: /^e+h+$/u,
  nl: /^(?:e+h+|um)$/u,
  pl: /^(?:y{2,}|e{2,})$/u,
};
/** What sounds like one of those, but is a word there. */
const WORDS: Partial<Record<Language, RegExp>> = {
  en: /^(?:eh|hum)$/u,
  fr: /^eh$/u,
  de: /^(?:um|er|eh)$/u,
  pt: /^um$/u,
  // This is how people in Rome say "il".
  it: /^er$/u,
  nl: /^er$/u,
  hi: /^hum$/u,
};
/** What people know them by. */
const EXAMPLES: Partial<Record<Language, string>> = {
  en: "um, uh",
  es: "eh, mmm",
  fr: "euh, hum",
  de: "äh, ähm",
  pt: "hum, ãh",
  it: "eh, ehm",
  nl: "eh, uhm",
  ru: "э, эм",
  ko: "음, 으음",
  ja: "えーと, あのー",
  zh: "呃",
  pl: "yyy, eee",
};
/** After a number, this is no sound: "5 mm". */
const UNIT = /^(?:mm|мм)$/u;
const NUMBER = /^\p{Nd}[\p{Nd}.,]*$/u;
/** What is one in English for sure, though maybe nobody speaks English. */
const SURELY = /^um(?:,|…|\.{3})/iu;
/** Whoever asks "Hm?" or calls "Eh!" says something. */
const SAYS_SOMETHING = /[?!？！؟]/u;

/** Whether a word is only a sound. The one before it can tell more. */
export type Hesitates = (word: string, before?: string) => boolean;

function build(languages: readonly Language[]): Hesitates {
  const [sounds, words] = [SOMETIMES, WORDS].map((some) =>
    languages.flatMap((language) => some[language] ?? []),
  );
  return (word, before = "") => {
    const written = bareWord(word);
    const plain = written.normalize("NFC").toLowerCase();
    if (!plain || SAYS_SOMETHING.test(word)) return false;
    if (ALWAYS.test(plain))
      return !(UNIT.test(plain) && NUMBER.test(bareWord(before)));
    return (
      sounds.some((sound) => sound.test(plain)) &&
      !words.some((other) => other.test(plain)) &&
      // People are taken to the ER.
      written !== "ER" &&
      (languages !== GUESS || SURELY.test(word))
    );
  };
}

/** Two of them, to tell people what is meant where they speak a language. */
export const exampleSounds = (languages: readonly Language[]): string =>
  languages.map((language) => EXAMPLES[language]).find(Boolean) ?? "hm, uhm";

const known = new Map<readonly Language[] | string, Hesitates>();
/** Tells hesitations from words where these languages are spoken. */
export function hesitationsIn(languages: readonly Language[]): Hesitates {
  const key = languages === GUESS ? GUESS : languages.join();
  const hesitates = known.get(key) ?? build(languages);
  known.set(key, hesitates);
  return hesitates;
}
