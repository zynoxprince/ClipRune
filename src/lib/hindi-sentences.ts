import type { Word } from "./types";

/** Verbs at the end of most sentences: "है", "था", "चाहिए" and "जाएगा". */
const ENDS =
  /^(?:हैं?|था|थे|थीं?|हूं|चाहिए|.+(?:ूंगा|ूंगी|[ेो]गा|[ेो]गी|[ेो]ंगे|[ेो]ंगी|एगा|एगी|एंगे|एंगी))$/u;
/** Others that are often followed by one of those, as in "गया है". */
const CAN_END =
  /^(?:गया|गई|गए|किया|किए|दिया|दी|दिए|लिया|ली|कहा|पाया|पाई|पाए|आया|आई|आए|हुआ|हुई|हुए|रहा|रही|रहे|हो|नहीं)$/u;
/** With one of these the same sentence goes on, even after a pause. */
const GOES_ON =
  /^(?:कि|जो|जिस.*|जिन.*|और|तथा|एवं|या|अथवा|तो|पर|लेकिन|मगर|परंतु|किंतु|बल्कि|हालांकि|क्योंकि|इसलिए|ताकि|जब|जबकि|जहां|जैस[ाेी]|यानी|अगर|यदि|चाहे|मानो|ना|न|नहीं|ही|भी|का|के|की|को|में|से|ने|तक|लिए|बाद|पहले|कारण|साथ|वाल[ाेी]|हैं?|था|थे|थीं?|होग.*|रहा|रहे|रही|गया|गई|गए|हुआ|हुए|हुई|सकत[ाेी]|जात[ाेी])$/u;
/** Whoever begins with it asks something. */
const ASKS = /^क्या$/u;
/** Small words that can come before that. */
const FILLS = /^(?:तो|और|लेकिन|अच्छा|मगर|पर|अब)$/u;

/** Seconds of silence after the last word of a sentence, at least. */
const PAUSE = 0.12;
const LONGER_PAUSE = 0.3;

/** A word without signs, and with letters that can be written in two ways. */
const plain = ({ text }: Word) =>
  text
    .normalize("NFC")
    .replace(/[^\p{Script=Devanagari}]|\u093c/gu, "")
    .replaceAll("ँ", "ं");

/**
 * Ends sentences for a speech model that writes Hindi without any signs. The
 * verb comes last there, and people pause after it. In doubt there is no end.
 */
export function endHindiSentences(words: readonly Word[]): Word[] {
  const written = words.map(plain);
  let first = 0;
  return words.map((word, index) => {
    const said = written[index];
    const next = words[index + 1];
    const pause = next ? next.start - word.end : Infinity;
    const isOver =
      ((ENDS.test(said) && pause >= PAUSE) ||
        (CAN_END.test(said) && pause >= LONGER_PAUSE)) &&
      !(next && GOES_ON.test(written[index + 1]));
    if (!isOver) return word;
    const begins = written.slice(first, index);
    first = index + 1;
    const opening = begins.find((some) => !FILLS.test(some)) ?? "";
    return { ...word, text: word.text + (ASKS.test(opening) ? "?" : "।") };
  });
}
