/**
 * Tells whether two words may have been the same one, before somebody said it
 * and a speech model wrote it down. That is about sound rather than spelling,
 * so letters which are hardly told apart count as one, and vowels count less
 * than what is between them.
 */

/** Marks above and below letters, and the vowel points of Arabic and Hebrew. */
const MARKS = /[\u0300-\u036f\u0591-\u05c7\u064b-\u0652\u0670]/g;
/** Signs of languages that do not put spaces between words. */
export const WITHOUT_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
export const hasUnspacedWords = (text: string) => WITHOUT_SPACES.test(text);
/** Letters that are no other one with a mark. */
const PLAIN: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};
/** Signs that are read out loud. */
const SPOKEN_SIGNS = "%‰$€£¥₹+=@#°";

/**
 * What of a word can be compared: its letters and digits, without case, marks
 * and punctuation. Nothing is left of what is not a word in that sense.
 */
export function lettersOf(word: string): string {
  if (WITHOUT_SPACES.test(word)) return "";
  const letters = word
    .toLowerCase()
    .normalize("NFD")
    .replace(MARKS, "")
    .replace(/[ßæœøłđðþı]/g, (letter) => PLAIN[letter])
    // 2,000 is 2000, but 3.5 is not 35.
    .replace(/(?<=\d),(?=\d{3}(?!\d))/g, "")
    .replace(/(?<!\d)[.,:]|[.,:](?!\d)/g, "")
    .replace(new RegExp(`[^\\p{L}\\p{M}\\p{N}.,:${SPOKEN_SIGNS}]`, "gu"), "");
  return /[\p{L}\p{N}]/u.test(letters) ? letters : "";
}

/** How the letters of other alphabets are written with Latin ones. */
const ALPHABETS = [
  "а-a б-b в-v г-g д-d е-e ж-j з-z и-i к-k л-l м-m н-n о-o п-p р-r с-s т-t",
  "у-u ф-f х-h ц-ts ч-ch ш-sh щ-sh ъ- ы-i ь- э-e ю-yu я-ya і-i є-ye ґ-g",
  "ђ-j ј-y љ-l њ-n ћ-ch џ-j",
  "α-a β-v γ-g δ-d ε-e ζ-z η-i θ-th ι-i κ-k λ-l μ-m ν-n ξ-ks ο-o π-p ρ-r",
  "σ-s ς-s τ-t υ-i φ-f χ-h ψ-ps ω-o",
];
const LATIN = new Map(
  ALPHABETS.flatMap((letters) =>
    letters.split(" ").map((pair) => pair.split("-") as [string, string]),
  ),
);

/** From left to right: what is written, and the one sign for how it sounds. */
const SOUNDS: readonly [written: RegExp, sound: string][] = [
  [/^(?:kn|gn)/g, "n"],
  [/^wr/g, "r"],
  [/gh(?=t|$)/g, ""],
  [/ph/g, "f"],
  [/th/g, "t"],
  [/(?:sch|tch|sh|ch|cz|sz|j)/g, "x"],
  [/c(?=[eiy])/g, "s"],
  [/(?:ck|c|q|g)/g, "k"],
  [/ea/g, "e"],
  [/ey$/g, "ay"],
  [/ew(?![aeiou])/g, "u"],
  [/(?<=.)ue$/g, "u"],
  [/(?<=[aeiou])w(?![aeiou])/g, ""],
  // Hardly anybody says the last letter of "make".
  [/(?<=.{3})e$/g, ""],
  [/z/g, "s"],
  [/d/g, "t"],
  [/b/g, "p"],
  [/[vw]/g, "f"],
  [/[ey]/g, "i"],
  [/o/g, "u"],
  [/(?<=.)h/g, ""],
];
/** How letters sound, roughly. Those of unknown scripts stay as they are. */
export function soundOf(letters: string): string {
  if (isNumber(letters)) return letters;
  const latin = [...letters]
    .map((letter) => LATIN.get(letter) ?? letter)
    .join("");
  if (!/^[a-z]+$/.test(latin)) return letters;
  // The letter x is two sounds, and stands for another one from here on.
  const sound = SOUNDS.reduce(
    (text, [written, sound]) => text.replace(written, sound),
    latin.replace(/x/g, "ks"),
  );
  return sound.replace(/(.)\1+/g, "$1");
}
const isNumber = (letters: string) => /\p{N}/u.test(letters);

/** What there is to hear of single sounds that count less than others. */
const WEIGHTS = new Float64Array(128).fill(1);
for (const letter of "aiuh") WEIGHTS[letter.charCodeAt(0)] = 0.5;
/** Sounds that are easily taken for each other have the same number. */
const GROUPS = new Uint8Array(128);
["aiu", "mn", "sx"].forEach((letters, at) => {
  for (const letter of letters) GROUPS[letter.charCodeAt(0)] = at + 1;
});
const weightAt = (sound: string, at: number) =>
  WEIGHTS[sound.charCodeAt(at)] ?? 1;
/** How much there is to hear of something. */
export function amountOf(sound: string): number {
  let amount = 0;
  for (let at = 0; at < sound.length; at++) amount += weightAt(sound, at);
  return amount;
}

/** How much has to be changed, taken out or put in. */
function changes(one: string, other: string): number {
  const width = other.length;
  let row = new Float64Array(width + 1);
  let next = new Float64Array(width + 1);
  for (let j = 0; j < width; j++) row[j + 1] = row[j] + weightAt(other, j);
  for (let i = 0; i < one.length; i++) {
    const letter = one.charCodeAt(i);
    const weight = weightAt(one, i);
    const group = GROUPS[letter];
    next[0] = row[0] + weight;
    for (let j = 0; j < width; j++) {
      const another = other.charCodeAt(j);
      const between =
        letter === another ? 0 : group && group === GROUPS[another] ? 0.5 : 1;
      next[j + 1] = Math.min(
        row[j + 1] + weight,
        next[j] + weightAt(other, j),
        row[j] + between,
      );
    }
    [row, next] = [next, row];
  }
  return row[width];
}
/** How much two sounds are alike, from 0 to 1. */
export const soundsAlike = (one: string, other: string) =>
  one === other
    ? 1
    : Math.max(
        0,
        1 - changes(one, other) / Math.max(amountOf(one), amountOf(other), 1),
      );

/** Beginnings that make another word, often the opposite, in some languages. */
const TURNS =
  " un in im il ir ex de des dis non on off up down out ein aus an ab auf e i";
/** Endings that make another number of the same word. */
const NUMBER_ENDINGS = [
  ["teen", "ty"],
  ["zehn", "zig"],
  ["zehn", "ssig"],
  ["tien", "tig"],
];
const NEGATED =
  /^(?:ca|do|does|did|is|are|was|were|have|has|had|wo|would|could|should|must|need|might|ai)nt$/;
const BIG_NUMBER = /^(?:m|b|tr)il+h?i?(?:on|ao|ard)/;
/** Languages whose days and months are known. */
const CALENDARS =
  "en de fr es it pt nl sv da nb fi pl cs sk hu ro hr tr id ru uk bg el";
let dates: Set<string> | undefined;
/** Whether it is a day of the week or a month. */
function isDate(letters: string): boolean {
  dates ??= new Set(
    CALENDARS.split(" ").flatMap((language) => {
      const days = new Intl.DateTimeFormat(language, { weekday: "long" });
      const months = new Intl.DateTimeFormat(language, { month: "long" });
      return Array.from({ length: 12 }, (_, at) => [
        days.format(new Date(2026, 0, at + 1)),
        months.format(new Date(2026, at, 1)),
      ])
        .flat()
        .map(lettersOf);
    }),
  );
  return dates.has(letters);
}

/**
 * Some words sound nearly the same, but turn a sentence into another one. What
 * was heard is never replaced by one of those.
 */
export function changesMeaning(one: string, other: string): boolean {
  if (one === other) return false;
  if (NEGATED.test(one) !== NEGATED.test(other)) return true;
  if (isDate(one) || isDate(other)) return true;
  if (BIG_NUMBER.test(one) && BIG_NUMBER.test(other) && one[0] !== other[0])
    return true;
  if (
    NUMBER_ENDINGS.some(
      ([a, b]) =>
        (one.endsWith(a) && other.endsWith(b)) ||
        (one.endsWith(b) && other.endsWith(a)),
    )
  )
    return true;
  const turns = TURNS.split(" ");
  return turns.some((turn) => {
    const rest = one.slice(turn.length);
    return (
      rest.length > 2 &&
      one.startsWith(turn) &&
      turns.some((another) => another !== turn && other === another + rest)
    );
  });
}

/**
 * How much two words sound alike, from 0 to 1. Numbers are the same or they are
 * not: nobody wants 15 to become 50.
 */
export function likeness(one: string, other: string): number {
  if (one === other) return 1;
  if (!one || !other || isNumber(one) || isNumber(other)) return 0;
  if (changesMeaning(one, other)) return 0;
  return soundsAlike(soundOf(one), soundOf(other));
}
