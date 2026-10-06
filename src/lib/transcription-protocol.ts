import type { SpeechModelId } from "./speech-models";
import type { SpeechChunk } from "./transcript";
import type { Waveform } from "./waveform";

export type TranscriptionOutput = { text: string; chunks: SpeechChunk[] };

export type TranscriptionRequest =
  | {
      type: "transcribe-source";
      jobId: string;
      source: Blob;
      duration: number;
      language: string;
      model?: SpeechModelId;
    }
  | {
      type: "transcribe-audio";
      jobId: string;
      audio: Float32Array;
      language: string;
      model?: SpeechModelId;
    };

export type TranscriptionResponse = { jobId: string } & (
  | { type: "needs-audio"; reason: string }
  | {
      type: "progress";
      progress: { status: string; progress?: number };
    }
  | { type: "status"; message: string }
  | { type: "waveform"; waveform: Waveform }
  | { type: "complete"; output: TranscriptionOutput }
  | { type: "error"; message: string }
);
