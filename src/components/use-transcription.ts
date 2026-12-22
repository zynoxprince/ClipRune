"use client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { tellOutside } from "@/lib/done-notice";
import { download, safeName } from "@/lib/media";
import {
  getCloudSpeechModel,
  getSpeechModel,
  type TranscriptionModelId,
} from "@/lib/speech-models";
import {
  serializeSubtitles,
  speechChunksToCues,
  type SpeechChunk,
} from "@/lib/transcript";
import { runTranscriptionJob } from "@/lib/transcription-job";
import type { PartialTranscription } from "@/lib/transcription-protocol";
import { uid, type Cue, type Project, type Word } from "@/lib/types";
import type { Waveform } from "@/lib/waveform";

/** Less than this many seconds of captions are quickly made again. */
const WORTH_KEEPING = 60;

type Captions = { cues: Cue[]; words?: Word[] };
export type TranscriptionProblem = {
  /** Empty when it was stopped on purpose. */
  message: string;
  /** Captions for the beginning of the video, up to a moment in it. */
  begun?: Captions & { until: number };
};
type Job = {
  controller: AbortController;
  project: Project;
  chunks: SpeechChunk[];
  words: Word[];
};

/** Captions made so far, when there are enough of them to be of any use. */
function begunCaptions({ project, chunks, words }: Job) {
  const cues = speechChunksToCues(chunks, project.duration);
  const until = cues.at(-1)?.end ?? 0;
  if (until < WORTH_KEEPING) return undefined;
  return {
    cues: cues.map((cue) => ({ ...cue, id: uid() })),
    ...(words.length ? { words } : {}),
    until,
  };
}

/** One transcription at a time, for the project and video that are open. */
export function useTranscription({
  projectRef,
  sourceRef,
  editorEpoch,
  media,
  apiKey,
  notify,
  onCaptions,
  onWaveform,
}: {
  projectRef: RefObject<Project | null>;
  sourceRef: RefObject<Blob | undefined>;
  /** Changes whenever a project is opened, even the same one again. */
  editorEpoch: RefObject<number>;
  media?: Blob;
  apiKey: string;
  notify: (message: string) => void;
  /** Returns whether the captions are in the project now. */
  onCaptions: (cues: Cue[], words?: Word[]) => boolean;
  onWaveform: (waveform: Waveform, source: Blob) => void;
}) {
  /** What is happening, or undefined when nothing is. */
  const [status, setStatus] = useState<string>();
  const [problem, setProblem] = useState<TranscriptionProblem | null>(null);
  const job = useRef<Job | null>(null);
  // A transcription can take a long time; its result meets today's editor.
  const editor = useRef({ notify, onCaptions, onWaveform });
  useLayoutEffect(() => {
    editor.current = { notify, onCaptions, onWaveform };
  });
  const [seen, setSeen] = useState(media);
  if (seen !== media) {
    setSeen(media);
    setProblem(null);
  }
  useEffect(
    () => () => {
      job.current?.controller.abort();
      job.current = null;
    },
    [],
  );

  /** Resolves to whether new captions are in the project now. */
  async function start(
    language: string,
    model: TranscriptionModelId,
  ): Promise<boolean> {
    const source = sourceRef.current;
    const project = projectRef.current;
    if (!source || !project || job.current) return false;
    const controller = new AbortController();
    const generation = editorEpoch.current;
    const own: Job = { controller, project, chunks: [], words: [] };
    job.current = own;
    const active = () =>
      job.current === own &&
      generation === editorEpoch.current &&
      projectRef.current?.id === project.id &&
      !controller.signal.aborted;
    setProblem(null);
    setStatus("Preparing audio…");
    try {
      const options = {
        source,
        duration: project.duration,
        language,
        signal: controller.signal,
        onStatus: (message: string) => {
          if (active()) setStatus(message);
        },
        onPartial: ({ chunks, words }: PartialTranscription) => {
          own.chunks.push(...chunks);
          if (words) own.words.push(...words);
        },
        onWaveform: (waveform: Waveform) => {
          if (active() && source === sourceRef.current)
            editor.current.onWaveform(waveform, source);
        },
      };
      const cloudModel = getCloudSpeechModel(model);
      const output = cloudModel
        ? await (
            await import("@/lib/cloud-transcription")
          ).runCloudTranscription({
            ...options,
            key: apiKey,
            model: cloudModel,
          })
        : await runTranscriptionJob({
            ...options,
            model: getSpeechModel(model).id,
          });
      if (!active()) return false;
      const cues = speechChunksToCues(
        output.chunks ?? [],
        project.duration,
      ).map((cue) => ({ ...cue, id: uid() }));
      if (!cues.length) {
        editor.current.notify(
          "No speech detected. Try importing a transcript.",
        );
        return false;
      }
      const changed =
        projectRef.current?.cues !== project.cues ||
        sourceRef.current !== source;
      if (!changed && editor.current.onCaptions(cues, output.words)) {
        tellOutside("Your captions are ready", project.name);
        return true;
      }
      download(
        new Blob([serializeSubtitles(cues)], {
          type: "application/x-subrip",
        }),
        `${safeName(project.name)}-generated.srt`,
      );
      editor.current.notify(
        changed
          ? "Your captions or source changed during transcription. Downloaded the generated SRT without replacing your edits."
          : "Generated captions exceed this project's limits. Downloaded the SRT so you can keep the transcript.",
      );
    } catch (error) {
      if (!active()) return false;
      const message =
        error instanceof Error
          ? error.message
          : "Could not prepare audio for transcription.";
      setProblem({ message, begun: begunCaptions(own) });
      tellOutside("Transcription needs attention", message);
    } finally {
      if (job.current === own) {
        job.current = null;
        setStatus(undefined);
      }
    }
    return false;
  }

  /** Ends it without a word, as when another project is opened. */
  function stop() {
    job.current?.controller.abort();
    job.current = null;
    setStatus(undefined);
    setProblem(null);
  }
  function cancel() {
    const begun = job.current ? begunCaptions(job.current) : undefined;
    stop();
    if (begun) setProblem({ message: "", begun });
    else notify("Transcription cancelled.");
  }
  function keepBegun() {
    if (problem?.begun && onCaptions(problem.begun.cues, problem.begun.words))
      setProblem(null);
  }

  return {
    busy: status !== undefined,
    status: status ?? "",
    problem,
    start,
    cancel,
    stop,
    keepBegun,
    dismiss: () => setProblem(null),
    /** For event handlers, which may run before the editor shows it. */
    isRunning: () => job.current !== null,
  };
}
