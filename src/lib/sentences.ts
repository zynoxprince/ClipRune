import type { Cue } from "./types";

export const ENDS_SENTENCE = /[.!?…。！？؟۔।]["'”’»)\]]*\s*$/u;
const SENTENCES = /[^.!?…。！？؟۔।]+(?:[.!?…。！？؟۔।]+["'”’»)\]]*|$)/gu;
/** A silence this long separates thoughts, whatever the punctuation says. */
export const PAUSE = 0.8;
/** Even a breathless speaker gets a break after this many words. */
const MAX_WORDS = 40;

export const spokenSentences = (text: string) =>
  (text.match(SENTENCES) ?? []).map((part) => part.trim()).filter(Boolean);
export const wordsOf = (text: string) =>
  text.trim().split(/\s+/).filter(Boolean);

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
