import { looseLetters, plainLetters, spellings } from "./hindi-spellings";

/**
 * Writes Hindi with Latin letters, the way people do it in chats and captions.
 * That is about how words look to them, not about a standard: what nobody says
 * is left out, and English words are written in English.
 */

/** Words with Hindi letters. Everything around them stays as it is. */
const WORDS = /[\u0900-\u0963\u0970-\u097f\u200c\u200d]+/g;

const pairs = (text: string) =>
  new Map(
    text
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split("-") as [string, string]),
  );
const CONSONANTS = pairs(`
  क-k ख-kh ग-g घ-gh ङ-n च-ch छ-chh ज-j झ-jh ञ-n ट-t ठ-th ड-d ढ-dh ण-n
  त-t थ-th द-d ध-dh न-n प-p फ-f ब-b भ-bh म-m य-y र-r ल-l व-v श-sh ष-sh
  स-s ह-h ळ-l ऩ-n ऱ-r ऴ-l क़-q ख़-kh ग़-g ज़-z ड़-d ढ़-dh फ़-f य़-y`);
/** Long ones are "A", "I" and "U" until it is known where in a word they are. */
const VOWELS = pairs(`
  अ-a आ-A इ-i ई-I उ-u ऊ-U ऋ-ri ए-e ऐ-ai ओ-o औ-au ऑ-o ऍ-e ऎ-e ऒ-o
  ा-A ि-i ी-I ु-u ू-U ृ-ri े-e ै-ai ो-o ौ-au ॉ-o ॅ-e ॆ-e ॊ-o`);
/** How the letters of English abbreviations are called. */
const LETTERS = pairs(`
  डब्ल्यू-W डब्लू-W एक्स-X क्यू-Q ज़ेड-Z जेड-Z वाई-Y आई-I आइ-I एफ-F एच-H एल-L एम-M
  एन-N आर-R एस-S यू-U बी-B सी-C डी-D जी-G जे-J के-K ओ-O पी-P टी-T वी-V ए-A ई-E`);
const NUKTA = "़";
const VIRAMA = "्";

type Syllable = {
  /** The consonant it begins with, if any. */
  onset: string;
  /** Empty if the next consonant follows right away. */
  vowel: string;
  /** Nobody has written the vowel: it is an "a", or nothing at all. */
  isImplied?: boolean;
  isNasal?: boolean;
};

function syllablesOf(word: string): Syllable[] {
  const syllables: Syllable[] = [];
  const letters = [...word];
  for (const [at, letter] of letters.entries()) {
    const last = syllables.at(-1);
    const isMarked = letters[at + 1] === NUKTA;
    const consonant = CONSONANTS.get(isMarked ? letter + NUKTA : letter);
    if (letter === "ञ" && last?.onset === "j" && !last.vowel)
      // The two letters of this one are never heard as such.
      Object.assign(last, { onset: "gy", vowel: "a", isImplied: true });
    else if (consonant)
      syllables.push({ onset: consonant, vowel: "a", isImplied: true });
    else if (letter === VIRAMA && last)
      Object.assign(last, { vowel: "", isImplied: false });
    else if (/[ँं]/.test(letter) && last) last.isNasal = true;
    else if (letter === "ः" && at === letters.length - 1)
      syllables.push({ onset: "h", vowel: "" });
    else if (letter === "ॐ") syllables.push({ onset: "", vowel: "om" });
    const vowel = VOWELS.get(letter);
    if (!vowel) continue;
    if (last?.isImplied && letter >= "ा")
      Object.assign(last, {
        // There is one "r" in "shri", although it is written twice.
        vowel: last.onset === "r" ? vowel.replace("ri", "i") : vowel,
        isImplied: false,
      });
    else syllables.push({ onset: "", vowel });
  }
  return syllables;
}

/** Endings before which a verb or an adjective loses a vowel. */
const isEnding = ({ onset, vowel, isNasal }: Syllable, isLast: boolean) =>
  /^[nt]$/.test(onset)
    ? /^[AeI]$/.test(vowel) && !(onset === "t" && vowel === "e" && isNasal)
    : /^[kvdgpm]$/.test(onset) && (!isLast || /^[AeI]$/.test(vowel));

/** Takes out vowels that are written nowhere because nobody says them. */
function withoutSilent(word: string): Syllable[] {
  const syllables = syllablesOf(word);
  const last = syllables.length - 1;
  const end = syllables[last];
  /** Whether two consonants without a vowel between them end here. */
  const follows = (at: number) => at > 0 && !syllables[at - 1].vowel;
  const isHeard = (at: number) => {
    const [before, here, next] = [-1, 0, 1].map((by) => syllables[at + by]);
    if (here.isNasal || follows(at)) return true;
    if (!next.vowel)
      // Two words in one, such as "Ramprasad".
      return !(
        !next.isImplied &&
        /^(?:[pbkgtd]|bh)$/.test(next.onset) &&
        syllables[at + 2]?.onset === "r" &&
        at + 2 < last
      );
    if (!next.onset || !before.vowel) return true;
    const isEnd = at === last - 1;
    const isBeforeEnding = isEnding(next, isEnd);
    // Words from Sanskrit end like "anumati".
    if (isEnd && next.vowel === "i") return true;
    if (before.isNasal && !isBeforeEnding) return true;
    if (next.onset === "t" && next.vowel === "e" && next.isNasal) return true;
    // Such as "shabdavali" and "padmavati".
    if (at > 1 && here.onset === "v" && next.vowel === "I") return true;
    // Such as "upkaran" and "udaharanon".
    if (at === last - 2 && /ण(?:ों)?$/.test(word)) return true;
    // Two vowels in a row could go: it is "vidhansabha", but "samajhna".
    return (
      !!before.isImplied &&
      !isBeforeEnding &&
      (isEnd ? at > 1 : follows(at - 1))
    );
  };
  if (last > 0 && end.isImplied && !end.isNasal) {
    const { onset, vowel } = syllables[last - 1];
    const isSaid = vowel
      ? end.onset === "y" && /^[iI]$/.test(vowel)
      : /^(?:sh|d|t)$/.test(onset)
        ? /^[yrvnm]$/.test(end.onset)
        : /^[yrv]$/.test(end.onset);
    if (!isSaid) end.vowel = "";
  }
  for (let at = last - 1; at > 0; at--)
    if (syllables[at].isImplied && !isHeard(at)) syllables[at].vowel = "";
  return syllables;
}

function byRules(word: string): string {
  const syllables = withoutSilent(word);
  const count = syllables.filter(({ vowel }) => vowel).length;
  return syllables
    .map(({ onset, vowel, isNasal, isImplied }, at) => {
      const before = syllables[at - 1];
      const next = syllables[at + 1];
      const rest = syllables.length - at - 1;
      // Only short words show how long their vowel is, such as "baat".
      const isLong = count === 1 && rest === 1;
      const isOpen = !at && !onset && syllables.length < 6;
      const long: Record<string, string> = {
        A: isLong || isOpen || (count === 1 && isNasal) ? "aa" : "a",
        I: isLong ? "ee" : "i",
        U: isLong ? "oo" : "u",
      };
      // It is "gaye" and "liye", and there is one "ch" in "achha".
      const isGlide =
        !onset && vowel === "e" && /^[aAiI]$/.test(before?.vowel ?? "");
      const isTwice =
        onset === "chh" && before?.onset === "ch" && !before.vowel;
      const start = isGlide ? "y" : isTwice ? "h" : onset;
      const isClosed = /^[pbm]/.test(next?.onset ?? "");
      const nasal = isClosed || (isImplied && !next) ? "m" : "n";
      return start + (long[vowel] ?? vowel) + (isNasal ? nasal : "");
    })
    .join("");
}

/** "HD", "UPI" and "ChatGPT" are spelled out in Hindi. */
function abbreviated(word: string): string | undefined {
  let [text, rest] = ["", word];
  while (rest) {
    const letter = [...LETTERS].find(([name]) => rest.startsWith(name));
    // A sign for a vowel belongs to the letter before it.
    if (!letter || /^[ऀ-ः़ा-ॏ]/.test(rest.slice(letter[0].length))) return;
    text += letter[1];
    rest = rest.slice(letter[0].length);
  }
  return text.length > 1 ? text : undefined;
}

const exact = new Map<string, string>();
const loose = new Map<string, string>();
const foreign = new Set<string>();
for (const [word, spelling] of [...spellings.hindi, ...spellings.foreign]) {
  const letters = plainLetters(word);
  if (!exact.has(letters)) exact.set(letters, spelling);
}
for (const [word, spelling] of spellings.foreign) {
  foreign.add(spelling);
  const letters = looseLetters(word);
  if (letters.length > 3 && !loose.has(letters)) loose.set(letters, spelling);
}

/** An English word that ends in a Hindi or an English way. */
function inflected(word: string): string | undefined {
  const [, stem, ending] = word.match(/^(.{3,}?)(्?[सज]|ों|ें)$/u) ?? [];
  const base = stem && (exact.get(stem) ?? loose.get(looseLetters(stem)));
  if (!base || !foreign.has(base)) return;
  if (/^[ोे]/.test(ending) && !/[aeiouy]$/.test(base))
    return base + (ending === "ों" ? "on" : "ein");
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ies`;
  return base + (/(?:s|x|z|ch|sh)$/.test(base) ? "es" : "s");
}

const known = new Map<string, string>();
function romanized(written: string): string {
  let word = known.get(written);
  if (word === undefined) {
    const letters = plainLetters(written.replace(/[\u200c\u200d]/g, ""));
    const plain = letters.replace(/॰/g, "");
    word =
      exact.get(letters) ??
      exact.get(plain) ??
      abbreviated(plain) ??
      loose.get(looseLetters(plain)) ??
      inflected(plain) ??
      byRules(written.replace(/[\u200c\u200d॰]/g, ""));
    known.set(written, word);
  }
  return word;
}

/** A text with Latin letters and digits only, as far as it was in Hindi. */
export const inLatinLetters = (text: string): string =>
  /[\u0900-\u097f]/.test(text)
    ? text
        .normalize("NFC")
        .replace(WORDS, romanized)
        .replace(/\s*[।॥]/g, ".")
        .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
    : text;
