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
import { hasHindiLetters, wantsLatinHindi } from "@/lib/hindi";
import { knownVoices } from "@/lib/known-voices";
import type { Range } from "@/lib/moves";
import { captionsOfParts } from "@/lib/part-captions";
import { captionsFromScript } from "@/lib/script-captions";
import { lastSaid } from "@/lib/sentences";
import {
  getCloudSpeechModel,
  localSpeechModel,
  type TranscriptionModelId,
} from "@/lib/speech-models";
import { serializeSubtitles, type SpeechChunk } from "@/lib/transcript";
import { runTranscriptionJob } from "@/lib/transcription-job";
import type { PartialTranscription } from "@/lib/transcription-protocol";
import { uid, type Project, type Word } from "@/lib/types";
import type { Waveform } from "@/lib/waveform";

/** Less than this many seconds of captions are quickly made again. */
const WORTH_KEEPING = 60;
/** Letters of what is being heard, to see that it goes well. */
const GLANCE = 150;
const NOBODY_HEARD =
  "Nobody was heard talking. Check the spoken language, try another speech model, or import a transcript.";

/** Captions as they were heard, and how the script has them if it was read. */
export type HeardCaptions = Captions & {
  /** The same in Latin letters, if somebody wants to have Hindi that way. */
  latin?: Captions;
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
  /** How to write Hindi with Latin letters, where that is spoken. */
  latin?: typeof import("@/lib/latin-captions");
  chunks: SpeechChunk[];
  words: Word[];
};

function captionsOf(
  heard: { chunks: SpeechChunk[]; words?: Word[] },
  { project, excerpt, only, latin }: Omit<Job, "chunks" | "words">,
): HeardCaptions {
  const { script } = project;
  const source = excerpt ?? project;
  const isHindi =
    !!latin && heard.chunks.some(({ text }) => hasHindiLetters(text));
  // A script says in which letters somebody writes, and how.
  const isLatin = isHindi && !!script && !hasHindiLetters(script);
  const read = script
    ? captionsFromScript(
        isLatin ? latin.latinSpeech(heard) : heard,
        script,
        source,
      )
    : null;
  const placed = ({ cues, words }: Captions): Captions => {
    const inPlace = <T extends Range>(said: T[]) =>
      excerpt ? inSource(excerpt, said) : said;
    return {
      cues: inPlace(cues).map((cue) => ({ ...cue, id: uid() })),
      ...(words?.length && { words: inPlace(words) }),
    };
  };
  const captions = placed({
    cues: captionsOfParts(heard.chunks, source),
    words: heard.words,
  });
  const wanted = (captions: Captions) =>
    isHindi && wantsLatinHindi() ? latin.latinCaptions(captions) : undefined;
  const written = read && placed(read);
  return {
    ...captions,
    latin: wanted(captions),
    ...(written && {
      read: {
        ...(wanted(written) ?? written),
        // Somebody who spells a word in another way has heard the same one.
        corrected: isLatin ? 0 : read.corrected,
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
  const [listens, setListens] = useState(false);
  const [heard, setHeard] = useState("");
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
    setListens(false);
    setHeard("");
    try {
      if (language === "hindi")
        // Without it, captions have the letters that the model writes.
        own.latin = await import("@/lib/latin-captions").catch(() => undefined);
      if (!active()) return;
      const options = {
        source,
        duration: project.duration,
        excerpt,
        language,
        signal: controller.signal,
        onStatus: (message: string, isListening = false) => {
          if (!active()) return;
          setStatus(message);
          setListens(isListening);
        },
        onPartial: ({ chunks, words }: PartialTranscription) => {
          own.chunks.push(...chunks);
          if (words) own.words.push(...words);
          if (active()) setHeard(lastSaid(own.chunks, GLANCE));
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
            model: localSpeechModel(model, language),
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
    /** Models in the cloud are always there. */
    listens: inCloud || listens,
    /** The last words so far. */
    heard,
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
