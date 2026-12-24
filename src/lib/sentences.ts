import type { Cue } from "./types";

export const ENDS_SENTENCE = /[.!?…。！？؟۔।॥]["'”’»)\]]*\s*$/u;
const SENTENCES = /[^.!?…。！？؟۔।॥]+(?:[.!?…。！？؟۔।॥]+["'”’»)\]]*|$)/gu;
/** A silence this long separates thoughts, whatever the punctuation says. */
export const PAUSE = 0.8;
/** Even a breathless speaker gets a break after this many words. */
const MAX_WORDS = 40;

export const spokenSentences = (text: string) =>
  (text.match(SENTENCES) ?? []).map((part) => part.trim()).filter(Boolean);

/** Signs that belong to the word before them, although a space is between. */
const CLOSES = /^[-–—…!?:;.,»”’"')\]%‰€°।॥۔؟،؛]+$/u;
/** Signs that belong to the word after them. */
const OPENS = /^[«“„‚‹([¿¡]+$/u;
const DASH = /^[-–—]+$/;
/**
 * The words of a text. A sign on its own is none: "wait – what", "50 %" and the
 * French "vraiment ?" have two words, or one.
 */
export function wordsOf(text: string): string[] {
  const words: string[] = [];
  let opening = "";
  for (const part of text.split(/\s+/).filter(Boolean)) {
    const last = words.at(-1);
    // Somebody else begins to speak after "Hi. – Hello."
    const answers = DASH.test(part) && !!last && ENDS_SENTENCE.test(last);
    if (last && !opening && !answers && CLOSES.test(part))
      words[words.length - 1] = `${last} ${part}`;
    else if (OPENS.test(part) || CLOSES.test(part)) opening += `${part} `;
    else {
      words.push(opening + part);
      opening = "";
    }
  }
  if (opening) words.push(opening.trim());
  return words;
}

/** Automatic captions often come without any punctuation to go by. */
export const isPunctuated = (cues: readonly Cue[]) =>
  cues.filter((cue) => ENDS_SENTENCE.test(cue.text)).length > cues.length * 0.1;

/**
 * Captions are cut to fit the screen; this puts their sentences back together.
 * Expects captions in order, and leaves those without punctuation alone.
 */
export function joinSentences(cues: readonly Cue[]): Cue[] {
  if (!isPunctuated(cues)) return [...cues];
  const joined: Cue[] = [];
  let unfinished = false;
  let length = 0;
  for (const cue of cues) {
    const last = joined[joined.length - 1];
    if (
      unfinished &&
      length < MAX_WORDS &&
      cue.speaker === last.speaker &&
      cue.start - last.end < PAUSE
    )
      joined[joined.length - 1] = {
        ...last,
        end: Math.max(last.end, cue.end),
        text: `${last.text} ${cue.text}`,
      };
    else {
      joined.push(cue);
      length = 0;
    }
    length += wordsOf(cue.text).length;
    unfinished = !ENDS_SENTENCE.test(cue.text);
  }
  return joined;
}
