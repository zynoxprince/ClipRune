import type { Excerpt } from "./excerpts";
import type { SpeechModelId } from "./speech-models";
import type { SpeechChunk } from "./transcript";
import type { Word } from "./types";
import type { Waveform } from "./waveform";

export type TranscriptionOutput = {
  text: string;
  chunks: SpeechChunk[];
  /** When every word is said, and by whom, if a model knows that. */
  words?: Word[];
};

/** What was understood since the last time, while the rest still runs. */
export type PartialTranscription = Pick<
  TranscriptionOutput,
  "chunks" | "words"
>;

export type TranscriptionRequest =
  | {
      /** Only gets everything here that recognizing speech needs. */
      type: "load-model";
      jobId: string;
      model: SpeechModelId;
    }
  | {
      type: "transcribe-source";
      jobId: string;
      source: Blob;
      duration: number;
      /** Only this is wanted of the source, as if there was nothing else. */
      excerpt?: Pick<Excerpt, "duration" | "stretches">;
      language: string;
      model: SpeechModelId;
    }
  | {
      type: "transcribe-audio";
      jobId: string;
      audio: Float32Array;
      language: string;
      model: SpeechModelId;
    };

export type TranscriptionResponse = { jobId: string } & (
  | { type: "needs-audio"; reason: string }
  | {
      type: "progress";
      progress: {
        status: string;
        /** In percent, and in bytes, of one file. */
        progress?: number;
        /** The connection has broken, and it tries again. */
        isInterrupted?: boolean;
        file?: string;
        loaded?: number;
      };
    }
  | { type: "model-ready" }
  | { type: "status"; message: string }
  | { type: "partial"; part: PartialTranscription }
  | { type: "waveform"; waveform: Waveform }
  | { type: "complete"; output: TranscriptionOutput }
  | { type: "error"; message: string }
);
