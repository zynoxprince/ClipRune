/**
 * Tells which languages are spoken by the words that nobody can do without. A
 * speech model does not say it, and many people mix two of them.
 */

/** The languages that ClipRune knows something about. */
export type Language =
  | "en"
  | "es"
  | "fr"
  | "de"
  | "pt"
  | "it"
  | "nl"
  | "hi"
  | "ru"
  | "ar"
  | "ko"
  | "ja"
  | "zh"
  | "pl";

/**
 * Words that nobody can do without, to tell which language is spoken. Of any
 * text in one of these languages they are a sixth or more, and of a text in
 * another one at most a twentieth. "Um" and "er" tell nothing: they are words
 * in some languages and hesitations in others.
 */
const COMMON: Partial<Record<Language, string>> = {
  en: `the and of that it you for this have with are but not they my what just
    like your he she his her how would them there one out when then who get got
    know going from about im its dont`,
  es: `el los las y es una con del pero muy yo lo eso esto cuando hay ya su fue
    tiene porque asi donde soy estoy esta al`,
  fr: `les des et est pas elle vous nous qui dans pour sur mais du au une avec
    etre ai sont fait bien cette comme plus tout on mon je c'est j'ai ça`,
  de: `der das und ist nicht ich ein eine zu mit den auf wir sie auch dass war
    aber wie im von für hat sich noch du mir mich ja dem es`,
  pt: `o os e uma nao em eu ele ela voce com mais mas isso foi muito vai
    aqui gente da na ao sao pra`,
  it: `il gli che di per non sono ho questo quello anche piu perche della nel
    cosa tutto bene del hai ma dei`,
  nl: `het een van ik dat niet ze op zijn voor met maar wat ook hij aan heb
    hebben dan nog wel naar te bij`,
  hi: `hai ka ki ko mein nahi nahin kya yeh ye woh aur toh bhi tha thi hain kar
    raha rahe mujhe tum hum ek yaar bhai ho gaya
    के है में की से और को का हैं पर भी एक तो यह ये वो नहीं था थे हम मैं आप ने`,
  pl: `i w nie na sie z jest ze jak co tak ale ty juz po czy tylko mnie jestem`,
  ru: "и что это как его она они или если уже еще было когда только так но все",
  ar: "في من على ان الى هذا هذه مع التي الذي كان هو هي ما لا عن لم كل انا",
};
/** Letters that only one of these languages has. */
const LETTERS: readonly [Language, RegExp][] = [
  ["ko", /\p{Script=Hangul}/u],
  ["ja", /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ["zh", /\p{Script=Han}/u],
];
const SPOKEN_SHARE = 0.1;
/** Short texts have words that also exist elsewhere, but not as many. */
const SECOND_LANGUAGE = 0.4;
/** Nobody says so many words without some of those that everybody needs. */
const ENOUGH = 40;
/** So many words tell it as well as all of them. */
const SAMPLE = 1500;

/** Letters and signs that are written in more than one way. */
const SAME: Readonly<Record<string, string>> = {
  ...{ ё: "е", й: "и", أ: "ا", إ: "ا", آ: "ا", ة: "ه", ى: "ي" },
  ...{ "’": "'", "‘": "'" },
  // Hindi letters with a dot below, which not everybody writes.
  ...Object.fromEntries(
    [..."कखगजडढफय"].map((letter, at) => [
      String.fromCharCode(0x958 + at),
      letter,
    ]),
  ),
};
/** The dot can also be a sign of its own. */
export const DOT = "\u093c";
/** Accents, but not the dots that make another letter of a German one. */
const ACCENTED = /^\p{L}[\u0300-\u0303\u0327]$/u;
/** A text to compare, with every letter still in its place. */
export const folded = (text: string): string =>
  text.replace(/[^ -~]|[A-Z]/gu, (letter) => {
    const small = letter.toLowerCase();
    // Some letters are longer when they are small.
    if (small.length !== letter.length) return letter;
    const parts = small.normalize("NFD");
    if (small !== "ñ" && ACCENTED.test(parts)) return parts[0];
    return SAME[small] ?? small;
  });

/** The words of a list. */
export const listed = (words = "") => words.split(/\s+/).filter(Boolean);

/** What a few words are taken for if they do not tell their language. */
export const GUESS: readonly Language[] = ["en"];
let spokenIn: Map<string, Language[]> | undefined;
/**
 * Which languages some words are from, the most common one first. A longer text
 * that does not tell is from none of the languages that are known here.
 */
export function languagesOf(words: readonly string[]): readonly Language[] {
  if (!spokenIn) {
    spokenIn = new Map();
    for (const [language, common] of Object.entries(COMMON))
      for (const word of listed(folded(common)))
        spokenIn.set(word, [
          ...(spokenIn.get(word) ?? []),
          language as Language,
        ]);
  }
  const step = Math.max(1, Math.floor(words.length / SAMPLE));
  const counts = new Map<Language, number>();
  let all = 0;
  for (let at = 0; at < words.length; at += step) {
    const [word] = folded(words[at]).match(/\p{L}[\p{L}\p{M}']*/u) ?? [];
    if (!word) continue;
    all++;
    const [own] = LETTERS.find(([, letters]) => letters.test(word)) ?? [];
    for (const language of own ? [own] : (spokenIn.get(word) ?? []))
      counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  // Japanese has signs of Chinese as well, and Chinese none of the Japanese.
  if (counts.has("ja") && counts.has("zh")) {
    counts.set("ja", counts.get("ja")! + counts.get("zh")!);
    counts.delete("zh");
  }
  const least = Math.max(
    all * SPOKEN_SHARE,
    Math.max(0, ...counts.values()) * SECOND_LANGUAGE,
  );
  const spoken = [...counts]
    .filter(([, count]) => count >= least)
    .sort((a, b) => b[1] - a[1])
    .map(([language]) => language);
  // Hardly anybody speaks Hindi without some English in it.
  if (spoken.includes("hi") && !spoken.includes("en")) spoken.push("en");
  return spoken.length || all >= ENOUGH ? spoken : GUESS;
}

/** All that is said in a video, as words or as captions. */
export type Said = readonly { text: string }[];
const known = new WeakMap<Said, readonly Language[]>();
/** The same for a transcript. It is only asked once, however long it is. */
export function languagesIn(said: Said): readonly Language[] {
  let languages = known.get(said);
  if (!languages) {
    // A part of a long transcript tells it as well as all of it.
    const step = Math.max(1, Math.floor(said.length / SAMPLE));
    const some = said.filter((_, index) => index % step === 0);
    languages = languagesOf(some.flatMap(({ text }) => text.split(/\s+/)));
    known.set(said, languages);
  }
  return languages;
}
