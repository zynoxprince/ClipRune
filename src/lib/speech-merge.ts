/*
 * SPDX-License-Identifier: Apache-2.0
 * Adapted from Hugging Face Transformers.js 4.3.0 WhisperTokenizer:
 * src/models/whisper/tokenization_whisper.js (_decode_asr and
 * findLongestCommonSequence). See public/licenses/NOTICE.txt and
 * public/licenses/Transformers-Apache-2.0.txt for provenance and license.
 *
 * Changes: retain segment-only decoding state between model windows, emit
 * completed segments incrementally, and bound unresolved/token input sizes.
 * Uses public tokenizer.decode and metadata; no private tokenizer methods.
 */
import type { SpeechChunk } from "./transcript";

export const MAX_PENDING_SPEECH_TOKENS = 8192;
export const MAX_SPEECH_WINDOW_TOKENS = 4096;

export type SpeechTokenizer = {
  readonly timestamp_begin: number;
  readonly all_special_ids: readonly number[];
  decode: (tokens: number[]) => string;
};
export type SpeechStride = readonly [number, number, number];

/** Preserve Whisper's segment boundaries and BPE overlap behavior. */
export class SpeechSegmentMerger {
  private readonly begin: number;
  private readonly end: number;
  private readonly special: Set<number>;
  private readonly precision = 0.02;
  private timeOffset = 0;
  private previous: number[][] = [];
  private chunk: SpeechChunk = { text: "", timestamp: [null, null] };
  private skip = false;
  private finished = false;

  constructor(
    private readonly tokenizer: SpeechTokenizer,
    private readonly maxPendingTokens = MAX_PENDING_SPEECH_TOKENS,
  ) {
    if (
      !Number.isSafeInteger(tokenizer.timestamp_begin) ||
      tokenizer.timestamp_begin <= 0 ||
      !Number.isSafeInteger(maxPendingTokens) ||
      maxPendingTokens <= 0 ||
      maxPendingTokens > MAX_PENDING_SPEECH_TOKENS
    )
      throw new Error("Unsupported speech tokenizer configuration.");
    this.begin = tokenizer.timestamp_begin;
    this.end = this.begin + 1500;
    this.special = new Set(tokenizer.all_special_ids);
  }

  push(rawTokens: readonly (number | bigint)[], stride: SpeechStride) {
    if (this.finished) throw new Error("The speech stream already finished.");
    if (rawTokens.length > MAX_SPEECH_WINDOW_TOKENS)
      throw new Error(
        "The speech model returned too many tokens in one window.",
      );
    const tokens = Array.from(rawTokens, Number);
    if (
      tokens.some(
        (token) =>
          !Number.isSafeInteger(token) || token < 0 || token > this.end,
      )
    )
      throw new Error("The speech model returned invalid tokens.");
    const [length, leftStride, rightStride] = stride;
    if (
      ![length, leftStride, rightStride].every(Number.isFinite) ||
      length <= 0 ||
      length > 30 ||
      leftStride < 0 ||
      rightStride < 0 ||
      leftStride + rightStride >= length
    )
      throw new Error("Invalid speech window timing.");
    this.timeOffset -= leftStride;
    let lastTimestamp: number | null = null;
    const firstTimestamp = this.begin + leftStride / this.precision;
    const rightStart = length - rightStride;
    if (rightStride) {
      for (let i = tokens.length - 1; i >= 0; i--) {
        const token = tokens[i];
        if (token >= this.begin) {
          if (
            lastTimestamp !== null &&
            (token - this.begin) * this.precision < rightStart
          )
            break;
          lastTimestamp = token;
        }
      }
    }
    let current: number[] = [];
    const output: SpeechChunk[] = [];
    for (const token of tokens) {
      if (this.special.has(token)) continue;
      if (token >= this.begin && token <= this.end) {
        const time =
          Math.round(
            ((token - this.begin) * this.precision + this.timeOffset) * 100,
          ) / 100;
        if (lastTimestamp !== null && token >= lastTimestamp) {
          this.skip = true;
        } else if (
          this.skip ||
          (this.previous.length > 0 && token < firstTimestamp)
        ) {
          this.skip = false;
        } else if (this.chunk.timestamp[0] === null) {
          this.chunk.timestamp[0] = time;
        } else if (time !== this.chunk.timestamp[0]) {
          this.chunk.timestamp[1] = time;
          this.appendPending(current);
          this.chunk.text = this.tokenizer.decode(
            resolveOverlap(this.previous),
          );
          output.push(this.chunk);
          this.previous = [];
          current = [];
          this.chunk = { text: "", timestamp: [null, null] };
        }
      } else {
        current.push(token);
      }
    }
    this.timeOffset += length - rightStride;
    if (current.length) this.appendPending(current);
    else if (this.previous.every((tokens) => !tokens.length)) {
      this.chunk = { text: "", timestamp: [null, null] };
      this.previous = [];
    }
    return output;
  }

  private appendPending(tokens: number[]) {
    const count = this.previous.reduce((sum, item) => sum + item.length, 0);
    if (count + tokens.length > this.maxPendingTokens)
      throw new Error(
        "The speech model could not find reliable timestamp boundaries. Try a shorter recording or import a transcript.",
      );
    this.previous.push(tokens);
  }

  finish() {
    if (this.finished) throw new Error("The speech stream already finished.");
    this.finished = true;
    if (!this.previous.length) return [];
    this.chunk.text = this.tokenizer.decode(resolveOverlap(this.previous));
    this.previous = [];
    return [this.chunk];
  }
}

/** Apache-2.0 adaptation of Transformers.js 4.3.0 token overlap matching. */
function resolveOverlap(sequences: readonly number[][]) {
  let left = sequences[0] ?? [];
  const output: number[] = [];
  for (const right of sequences.slice(1)) {
    let best = 0;
    let indices = [left.length, left.length, 0, 0];
    for (let shift = 1; shift < left.length + right.length; shift++) {
      const leftStart = Math.max(0, left.length - shift);
      const leftStop = Math.min(
        left.length,
        left.length + right.length - shift,
      );
      const rightStart = Math.max(0, shift - left.length);
      const rightStop = Math.min(right.length, shift);
      let matches = 0;
      for (let i = 0; i < leftStop - leftStart; i++)
        if (left[leftStart + i] === right[rightStart + i]) matches++;
      const score = matches / shift + shift / 10000;
      if (matches > 1 && score > best) {
        best = score;
        indices = [leftStart, leftStop, rightStart, rightStop];
      }
    }
    const [leftStart, leftStop, rightStart, rightStop] = indices;
    output.push(...left.slice(0, Math.floor((leftStart + leftStop) / 2)));
    left = right.slice(Math.floor((rightStart + rightStop) / 2));
  }
  output.push(...left);
  return output;
}
