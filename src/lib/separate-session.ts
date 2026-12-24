import {
  createSoundMatcher,
  type HeardFile,
  type Listened,
  type SoundMatcher,
} from "./match-sounds";
import { NoAudioError } from "./no-audio-error";
import { readSound, type SoundFile } from "./read-sound";
import { placedAt, plannedFor, type SoundWishes } from "./separate-sound";
import type { SeparateFile } from "./separate-source";
import type { Fit } from "./sound-fit";
import { uid } from "./types";
import type { Waveform } from "./waveform";

type Named = {
  id: string;
  /** What its file is called. */
  name: string;
};
/** A recording of which nobody knows yet where it belongs. */
type Working = Named & {
  /** Files that no browser reads become others that they do. */
  stage: "reading" | "listening";
  /** How far that is, from 0 to 1. */
  share: number;
  /** In seconds, once it is known. */
  duration?: number;
};
type Useless = Named & { stage: "failed"; problem: string };
/** A recording that was compared with the video. */
export type ReadyItem = Named & { stage: "ready" } & SoundFile &
  HeardFile & {
    /** Where it was found, which can be nowhere. */
    found: readonly Fit[];
    /** Where it begins instead if somebody has placed it, in seconds. */
    begins?: number;
  };
export type SeparateItem = Working | Useless | ReadyItem;
export const isReady = (item: SeparateItem): item is ReadyItem =>
  item.stage === "ready";
export const isWorking = (item: SeparateItem): item is Working =>
  item.stage === "reading" || item.stage === "listening";

/** What is known about the video's own sound. */
export type OwnSoundState =
  | { stage: "listening"; share: number }
  | { stage: "heard"; waveform: Waveform; fine: Float32Array }
  | { stage: "silent" }
  | { stage: "failed"; problem: string };
export type SeparateState = {
  items: readonly SeparateItem[];
  own: OwnSoundState;
};

/** How far it is until somebody knows where a recording belongs, from 0 to 1. */
export function shareOf(
  { share, duration = 0 }: Working,
  own: OwnSoundState,
  /** How long the video is. */
  seconds: number,
): number {
  const other = own.stage === "listening" ? own.share : 1;
  return (share * duration + other * seconds) / (duration + seconds);
}

/** A recording that is heard in the video, and where. */
export type PlacedItem = SeparateFile & Pick<ReadyItem, "id" | "name" | "fine">;
/** Everything that is heard in the end, and how. */
export function placedItems(
  { items, own }: SeparateState,
  /** How long the video is. */
  seconds: number,
  wishes: SoundWishes,
): PlacedItem[] {
  const used = items.filter(isReady).flatMap((item) => {
    const { found, begins, duration } = item;
    const fits =
      begins === undefined ? found : placedAt(begins, { duration, seconds });
    return fits.length ? [{ ...item, fits }] : [];
  });
  const video = own.stage === "heard" ? own.waveform : undefined;
  const planned = plannedFor(used, { video, seconds, wishes });
  return used.map(({ id, name, fine, media, duration, isUneven }, index) => ({
    ...{ id, name, fine, media, duration },
    isMono: wishes.isMono ?? isUneven,
    ...planned[index],
  }));
}

export type SeparateSession = ReturnType<typeof createSeparateSession>;

/**
 * Takes recordings that somebody has made next to a video, and finds out where
 * they belong. What it cannot find, people can put into its place themselves.
 */
export function createSeparateSession({
  media,
  seconds,
  breaks,
}: {
  media: Blob;
  /** How long the video is. */
  seconds: number;
  /** Where it begins to show something else. */
  breaks: readonly number[];
}) {
  type Opened = {
    matcher: SoundMatcher;
    /** Nothing if there is nothing to compare a recording with. */
    own: Promise<Listened | undefined>;
  };
  let opened: Opened | undefined;
  const listeners = new Set<() => void>();
  let state: SeparateState = {
    items: [],
    own: { stage: "listening", share: 0 },
  };
  /** What was chosen, and what ends the work with it. */
  const files = new Map<string, File>();
  const working = new Map<string, AbortController>();
  /** This device reads one of them after the other. */
  let turn: Promise<unknown> = Promise.resolve();

  function tell(changes: Partial<SeparateState>) {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  }
  const withItem = (id: string, change: (item: SeparateItem) => SeparateItem) =>
    tell({
      items: state.items.map((item) => (item.id === id ? change(item) : item)),
    });

  async function listenToVideo(matcher: SoundMatcher) {
    const report = (own: OwnSoundState) => {
      if (opened?.matcher === matcher) tell({ own });
    };
    try {
      const heard = await matcher.listen(media, {
        duration: seconds,
        onProgress: (share) => report({ stage: "listening", share }),
      });
      const { waveform, fine } = heard;
      report({ stage: "heard", waveform, fine });
      return heard;
    } catch (error) {
      report(
        error instanceof NoAudioError
          ? { stage: "silent" }
          : { stage: "failed", problem: (error as Error).message },
      );
    }
  }

  /** Finds out where one of them belongs, or why nobody can use it. */
  async function examine(id: string, file: File, { matcher, own }: Opened) {
    const controller = new AbortController();
    const { signal } = controller;
    working.set(id, controller);
    const named = { id, name: file.name };
    const report = (item: SeparateItem) => {
      if (!signal.aborted) withItem(id, () => item);
    };
    const hearing = turn.then(async () => {
      signal.throwIfAborted();
      const sound = await readSound(file, {
        signal,
        onProgress: (share) => report({ ...named, stage: "reading", share }),
      });
      const { media, duration } = sound;
      const listening = { ...named, stage: "listening", duration } as const;
      report({ ...listening, share: 0 });
      const heard = await matcher.listen(media, {
        ...{ duration, signal },
        onProgress: (share) => report({ ...listening, share }),
      });
      return { ...sound, ...heard };
    });
    // The next one does not have to wait until this one is compared.
    turn = hearing.catch(() => {});
    try {
      const { id: heard, ...sound } = await hearing;
      // What was told last is how far it was a moment before the end.
      const { duration } = sound;
      report({ ...named, stage: "listening", duration, share: 1 });
      const video = await own;
      report({
        ...{ ...named, stage: "ready" },
        ...sound,
        // Without anything to compare it with, somebody has to place it.
        ...(video
          ? { found: await matcher.fit(video, { id: heard }, breaks) }
          : { found: [], begins: 0 }),
      });
    } catch (error) {
      const problem =
        error instanceof NoAudioError
          ? "There is nothing to hear in this file."
          : (error as Error).message;
      report({ ...named, stage: "failed", problem });
    }
  }

  return {
    state: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Begins to listen to the video, and to everything that is there. */
    open() {
      if (opened) return;
      const matcher = createSoundMatcher();
      opened = { matcher, own: listenToVideo(matcher) };
      turn = Promise.resolve();
      for (const [id, file] of files) void examine(id, file, opened);
    },
    /** Takes some files, except those that are there already. */
    add(more: readonly File[]) {
      const isKnown = ({ name, size, lastModified }: File) =>
        [...files.values()].some(
          (file) =>
            file.name === name &&
            file.size === size &&
            file.lastModified === lastModified,
        );
      for (const file of more) {
        if (isKnown(file)) continue;
        const id = uid();
        const { name } = file;
        files.set(id, file);
        tell({
          items: [...state.items, { id, name, stage: "reading", share: 0 }],
        });
        if (opened) void examine(id, file, opened);
      }
    },
    remove(id: string) {
      files.delete(id);
      working.get(id)?.abort();
      tell({ items: state.items.filter((item) => item.id !== id) });
    },
    /** Lets a recording begin somewhere, or puts it back to where it fits. */
    place: (id: string, begins: number | undefined) =>
      withItem(id, (item) => (isReady(item) ? { ...item, begins } : item)),
    /** Nobody waits for any of it anymore. */
    close() {
      for (const controller of working.values()) controller.abort();
      opened?.matcher.close();
      opened = undefined;
    },
  };
}
