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
import type { Captions } from "@/lib/correct-captions";
import { captionsOfParts } from "@/lib/part-captions";
import { captionsFromScript } from "@/lib/script-captions";
import {
  getCloudSpeechModel,
  getSpeechModel,
  type TranscriptionModelId,
} from "@/lib/speech-models";
import { serializeSubtitles, type SpeechChunk } from "@/lib/transcript";
import { runTranscriptionJob } from "@/lib/transcription-job";
import type { PartialTranscription } from "@/lib/transcription-protocol";
import { uid, type Project, type Word } from "@/lib/types";
import type { Waveform } from "@/lib/waveform";

/** Less than this many seconds of captions are quickly made again. */
const WORTH_KEEPING = 60;

/** Captions as they were heard, and how the script has them if it was read. */
export type HeardCaptions = Captions & {
  read?: Captions & { corrected: number };
};
export type TranscriptionProblem = {
  /** Empty when it was stopped on purpose. */
  message: string;
  /** Captions for the beginning of the video, up to a moment in it. */
  begun?: HeardCaptions & { until: number };
};
type Job = {
  controller: AbortController;
  project: Project;
  chunks: SpeechChunk[];
  words: Word[];
};

function captionsOf(
  heard: { chunks: SpeechChunk[]; words?: Word[] },
  project: Pick<Project, "duration" | "parts" | "script">,
): HeardCaptions {
  const { script } = project;
  const read = script ? captionsFromScript(heard, script, project) : null;
  const [cues, scriptCues] = [
    captionsOfParts(heard.chunks, project),
    read?.cues ?? [],
  ].map((cues) => cues.map((cue) => ({ ...cue, id: uid() })));
  return {
    cues,
    ...(heard.words?.length && { words: heard.words }),
    ...(read && { read: { ...read, cues: scriptCues } }),
  };
}
/** Captions made so far, when there are enough of them to be of any use. */
function begunCaptions(job: Job) {
  const captions = captionsOf(job, job.project);
  const until = captions.cues.at(-1)?.end ?? 0;
  return until < WORTH_KEEPING ? undefined : { ...captions, until };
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
  onCaptions: (captions: HeardCaptions) => boolean;
  onWaveform: (waveform: Waveform, source: Blob) => void;
}) {
  /** What is happening, or undefined when nothing is. */
  const [status, setStatus] = useState<string>();
  const [inCloud, setInCloud] = useState(false);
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
    const cloudModel = getCloudSpeechModel(model);
    setProblem(null);
    setInCloud(!!cloudModel);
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
      const captions = captionsOf(
        { ...output, chunks: output.chunks ?? [] },
        project,
      );
      if (!captions.cues.length) {
        editor.current.notify(
          "No speech detected. Try importing a transcript.",
        );
        return false;
      }
      const changed =
        projectRef.current?.cues !== project.cues ||
        sourceRef.current !== source;
      if (!changed && editor.current.onCaptions(captions)) {
        tellOutside("Your captions are ready", project.name);
        return true;
      }
      const { cues } = captions.read ?? captions;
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
    if (problem?.begun && onCaptions(problem.begun)) setProblem(null);
  }

  return {
    busy: status !== undefined,
    status: status ?? "",
    inCloud,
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
