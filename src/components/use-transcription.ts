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
import { excerptOf, inSource, saidWithin, type Excerpt } from "@/lib/excerpts";
import { knownVoices } from "@/lib/known-voices";
import type { Range } from "@/lib/moves";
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
const NOBODY_HEARD =
  "Nobody was heard talking. Check the spoken language, try another speech model, or import a transcript.";

/** Captions as they were heard, and how the script has them if it was read. */
export type HeardCaptions = Captions & {
  read?: Captions & { corrected: number };
  /** The stretches that they are for. Absent for all of the source. */
  only?: readonly Range[];
  /** All of these were listened to, so nobody talks where there are none. */
  complete?: boolean;
};
/** Nobody may have said anything, which is no failure. */
export type Transcribed = "added" | "nothing said" | undefined;
export type TranscriptionProblem = {
  /** Empty when it was stopped on purpose. */
  message: string;
  /** Captions for the beginning of the video, up to a moment in it. */
  begun?: HeardCaptions & { until: number };
};
type Job = {
  controller: AbortController;
  project: Project;
  /** What is listened to, unless that is all of the source. */
  excerpt?: Excerpt;
  only?: readonly Range[];
  chunks: SpeechChunk[];
  words: Word[];
};

function captionsOf(
  heard: { chunks: SpeechChunk[]; words?: Word[] },
  { project, excerpt, only }: Pick<Job, "project" | "excerpt" | "only">,
): HeardCaptions {
  const { script } = project;
  const source = excerpt ?? project;
  const read = script ? captionsFromScript(heard, script, source) : null;
  const placed = <T extends Range>(said: T[]) =>
    excerpt ? inSource(excerpt, said) : said;
  const [cues, scriptCues] = [
    captionsOfParts(heard.chunks, source),
    read?.cues ?? [],
  ].map((cues) => placed(cues).map((cue) => ({ ...cue, id: uid() })));
  return {
    cues,
    ...(heard.words?.length && { words: placed(heard.words) }),
    ...(read && {
      read: {
        ...read,
        cues: scriptCues,
        ...(read.words && { words: placed(read.words) }),
      },
    }),
    ...(only && { only }),
  };
}
/** Captions made so far, when there are enough of them to be of any use. */
function begunCaptions(job: Job) {
  const captions = captionsOf(job, job);
  const last = captions.cues.at(-1);
  if (!last) return;
  const [start, end] = job.chunks.at(-1)!.timestamp;
  const heard = job.excerpt ? (end ?? start ?? 0) : last.end;
  return heard < WORTH_KEEPING ? undefined : { ...captions, until: last.end };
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
  onNothingSaid,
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
  /** Gets where nobody talks, or nothing if that is everywhere. */
  onNothingSaid: (only?: readonly Range[]) => void;
  onWaveform: (waveform: Waveform, source: Blob) => void;
}) {
  /** What is happening, or undefined when nothing is. */
  const [status, setStatus] = useState<string>();
  const [inCloud, setInCloud] = useState(false);
  const [problem, setProblem] = useState<TranscriptionProblem | null>(null);
  const job = useRef<Job | null>(null);
  // A transcription can take a long time; its result meets today's editor.
  const latest = { notify, onCaptions, onNothingSaid, onWaveform };
  const editor = useRef(latest);
  useLayoutEffect(() => {
    editor.current = latest;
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

  /** Resolves to what has come of it. */
  async function start(
    language: string,
    model: TranscriptionModelId,
    /** What gets captions, while all the others stay as they are. */
    only?: readonly Range[],
  ): Promise<Transcribed> {
    const source = sourceRef.current;
    const project = projectRef.current;
    if (!source || !project || job.current) return;
    const controller = new AbortController();
    const generation = editorEpoch.current;
    const excerpt = only && excerptOf(project, only);
    const own: Job = {
      ...{ controller, project, excerpt, only },
      ...{ chunks: [], words: [] },
    };
    job.current = own;
    const active = () =>
      job.current === own &&
      generation === editorEpoch.current &&
      projectRef.current?.id === project.id &&
      !controller.signal.aborted;
    const fail = (message: string) => {
      setProblem({ message, begun: begunCaptions(own) });
      tellOutside("Transcription needs attention", message);
    };
    const cloudModel = getCloudSpeechModel(model);
    setProblem(null);
    setInCloud(!!cloudModel);
    setStatus("Preparing audio…");
    try {
      const options = {
        source,
        duration: project.duration,
        excerpt,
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
            // Whoever talks in the rest of it, too, is the same person.
            known: only && knownVoices(project),
            key: apiKey,
            model: cloudModel,
          })
        : await runTranscriptionJob({
            ...options,
            model: getSpeechModel(model).id,
          });
      if (!active()) return;
      const heard = { ...output, chunks: output.chunks ?? [] };
      const captions = { ...captionsOf(heard, own), complete: true };
      if (!captions.cues.length) {
        if (source === sourceRef.current) editor.current.onNothingSaid(only);
        // For a part of it that is an answer. For all of it, it is odd.
        if (!only) fail(NOBODY_HEARD);
        return "nothing said";
      }
      const current = projectRef.current!;
      // Captions of all the rest can be corrected in the meantime.
      const [before, now] = [project, current].map(({ cues }) =>
        only ? cues.filter(saidWithin(only)) : cues,
      );
      const isTaken = only
        ? before.length !== now.length ||
          before.some((cue, at) => cue !== now[at])
        : before !== now;
      const changed = isTaken || sourceRef.current !== source;
      if (!changed && editor.current.onCaptions(captions)) {
        tellOutside("Your captions are ready", project.name);
        return "added";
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
      if (!active()) return;
      fail(
        error instanceof Error
          ? error.message
          : "Could not prepare audio for transcription.",
      );
    } finally {
      if (job.current === own) {
        job.current = null;
        setStatus(undefined);
      }
    }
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
