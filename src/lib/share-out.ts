import { graphemes } from "./caption-layout";
import { idiomFor } from "./idiom";
import { languageCode, type LanguageName } from "./languages";
import { bareWord, wordsOf } from "./sentences";
import type { Language } from "./spoken-language";
import { hasUnspacedWords } from "./word-likeness";

/** A piece of a text that stays together. */
type Piece = {
  text: string;
  /** Whether a space comes before it. */
  isApart: boolean;
};

const OPENS = /^[\p{Ps}\p{Pi}¿¡]+$/u;
/** The words of a text, also where no spaces are between them. */
function piecesOf(text: string, language?: string): Piece[] {
  let segmenter: Intl.Segmenter | undefined;
  return wordsOf(text).flatMap((word) => {
    if (!hasUnspacedWords(word)) return [{ text: word, isApart: true }];
    segmenter ??= new Intl.Segmenter(language, { granularity: "word" });
    const pieces: Piece[] = [];
    let opening = "";
    for (const { segment } of segmenter.segment(word)) {
      const last = pieces[pieces.length - 1];
      if (/[\p{L}\p{N}]/u.test(segment)) {
        pieces.push({ text: opening + segment, isApart: !last });
        opening = "";
      } else if (OPENS.test(segment) || !last) opening += segment;
      else last.text += segment;
    }
    // Something has been opened, and nothing follows.
    if (pieces.length) pieces[pieces.length - 1].text += opening;
    else pieces.push({ text: opening, isApart: true });
    return pieces;
  });
}
const joined = (pieces: readonly Piece[]) =>
  pieces
    .map(({ text, isApart }, at) => (at && isApart ? ` ${text}` : text))
    .join("");

/**
 * Small words that belong to the one before them: "of the money" is "पैसों की"
 * in Hindi, and "お金の" in Japanese.
 */
const LATE = new Set(
  `का की के को में से पर ने तक है हैं हूँ हूं हो था थी थे भी ही तो
  ka ki ke ko mein me se par pe ne tak hai hain hoon hu ho tha thi bhi toh
  کا کی کے کو میں سے پر نے تک ہے ہیں ہوں تھا تھی تھے بھی ہی تو
  ਦਾ ਦੀ ਦੇ ਦੀਆਂ ਨੂੰ ਵਿੱਚ ਵਿਚ ਤੋਂ ਤੇ ਨੇ ਹੈ ਹਨ ਹਾਂ ਸੀ ਵੀ ਹੀ
  は が を に で と も の へ や か ね よ な だ た て ば ん から まで より です ます した って
  mi mı mu mü`.split(/\s+/),
);
/** The ones of Hindi are words of their own elsewhere, such as "me" and "se". */
const HAVE_LATE: ReadonlySet<LanguageName> = new Set([
  "Hindi",
  "Hinglish",
  "Japanese",
  "Punjabi",
  "Turkish",
  "Urdu",
]);

/** Where a sentence goes on as something of its own. */
const SIGN = /[.,;:!?…。、，；：！？؟،؛۔।॥–—]["'”’»)\]」』）】]*$/u;
/**
 * What a good place is worth, and what a bad one costs, in letters away from
 * the best place by time. These are shares of what a caption has on average.
 */
const WORTH = { sign: 0.45, small: 0.25, leading: 0.15 };

/**
 * Shares a text among captions that say the same in another language, each as
 * much of it as of the original. No word is lost, and none of them goes without
 * one: where there are too few, the same ones are seen for longer.
 */
export function shareOut(
  text: string,
  /** What the captions say, in the order in which that is said. */
  captions: readonly string[],
  language: LanguageName,
): string[] {
  const code = languageCode(language);
  const pieces = piecesOf(text, code);
  const [count, most] = [captions.length, pieces.length];
  if (!most) return captions.map(() => "");
  if (most < count)
    return captions.map(
      (_, at) => pieces[Math.floor((at * most) / count)].text,
    );
  const sums = (lengths: readonly number[]) => {
    let sum = 0;
    return [0, ...lengths.map((length) => (sum += length))];
  };
  /** Letters up to the end of each piece, and of each caption. */
  const written = sums(pieces.map(({ text }) => graphemes(text).length));
  const said = sums(captions.map((text) => Math.max(1, text.length)));
  // Nobody wants to read "one of the", and then wait for the rest of it.
  const { isSmall, announces } = idiomFor([code.split("-")[0] as Language]);
  const isLate = ({ text }: Piece) =>
    HAVE_LATE.has(language) && LATE.has(bareWord(text).toLowerCase());
  const costOf = (caption: number, piece: number) => {
    const wanted = (written[most] * said[caption]) / said[count];
    const [last, next] = [pieces[piece - 1], pieces[piece]];
    /** "In the" is worse than "I had", which goes on somehow, too. */
    const costs = isLate(next)
      ? WORTH.small + WORTH.leading
      : SIGN.test(last.text)
        ? -WORTH.sign
        : isLate(last) || !isSmall(last.text)
          ? 0
          : WORTH.small +
            (announces?.(next.text, last.text) ? WORTH.leading : 0);
    return Math.abs(written[piece] - wanted) + (written[most] / count) * costs;
  };
  /**
   * The best that the first captions can do if the last of them ends with a
   * piece, and which piece the one before it ends with then.
   */
  let best = pieces.map((_, piece) => (piece ? Infinity : 0));
  const ends: number[][] = [];
  for (let caption = 1; caption < count; caption++) {
    let before = 0;
    const from: number[] = [];
    best = pieces.map((_, piece) => {
      if (piece < caption) return Infinity;
      if (best[piece - 1] < best[before]) before = piece - 1;
      from[piece] = before;
      return best[before] + costOf(caption, piece);
    });
    ends.push(from);
  }
  /** Where every caption ends, from the last one to the first. */
  const breaks = [most];
  let last = best.indexOf(Math.min(...best));
  for (const from of ends.reverse()) {
    breaks.push(last);
    last = from[last];
  }
  breaks.push(0);
  breaks.reverse();
  return captions.map((_, at) =>
    joined(pieces.slice(breaks[at], breaks[at + 1])),
  );
}
