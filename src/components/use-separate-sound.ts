"use client";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { partRanges } from "@/lib/parts";
import type { SeparatePreview } from "@/lib/separate-preview";
import {
  createSeparateSession,
  placedItems,
  type PlacedItem,
} from "@/lib/separate-session";
import { leftOf, SOUND_WISHES } from "@/lib/separate-sound";
import type { Project } from "@/lib/types";
import type { Playback } from "./use-playback";

/** What somebody listens to while they decide. */
export type Hearing = "new" | "own";
/** Whoever still drags or types something does not want to hear it yet. */
const MOMENT_MS = 140;

/** Recordings that were made next to a video, and how they are heard in it. */
export function useSeparateSound(
  project: Project,
  media: Blob,
  /** What somebody has chosen before they came here. */
  files: readonly File[],
  playback: Playback,
) {
  const { duration: seconds } = project;
  const [session] = useState(() => {
    const [, ...others] = partRanges(project);
    const breaks = others.map(({ start }) => start);
    const session = createSeparateSession({ media, seconds, breaks });
    session.add(files);
    return session;
  });
  const { subscribe, state: read } = session;
  const state = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    session.open();
    return () => session.close();
  }, [session]);

  const [wishes, setWishes] = useState(SOUND_WISHES);
  const placed = useMemo(
    () => placedItems(state, seconds, wishes),
    [state, seconds, wishes],
  );
  const left = leftOf(wishes);
  const [hearing, setHearing] = useState<Hearing>("new");
  const { problem, isReady, awaken } = usePreview(
    { media, seconds },
    { placed, left },
    playback,
    hearing === "new",
  );
  return {
    ...{ session, state, placed, left },
    wishes,
    change: (changes: Partial<typeof wishes>) =>
      setWishes((wishes) => ({ ...wishes, ...changes })),
    hearing,
    listenTo(hearing: Hearing) {
      awaken();
      setHearing(hearing);
    },
    /** The new sound is heard, so the video itself has to be silent. */
    isHeard: isReady && hearing === "new",
    /** Why nobody can hear it. */
    problem,
    /** Browsers want a click before they play something. */
    awaken,
  };
}

/** Lets the new sound be heard in step with a video, before it is in there. */
function usePreview(
  { media, seconds }: { media: Blob; seconds: number },
  { placed, left }: { placed: readonly PlacedItem[]; left: number },
  { playing, time, now }: Playback,
  isWanted: boolean,
) {
  const [preview, setPreview] = useState<SeparatePreview>();
  /** The one that can be heard by now. */
  const [ready, setReady] = useState<SeparatePreview>();
  const [problem, setProblem] = useState("");
  const isUsed = placed.length > 0;
  useEffect(() => {
    if (!isUsed) return;
    let made: SeparatePreview | undefined;
    let isOver = false;
    const fail = (reason: unknown) => {
      if (!isOver) setProblem((reason as Error).message);
    };
    import("@/lib/separate-preview")
      .then(({ createSeparatePreview }) => {
        if (isOver) return;
        made = createSeparatePreview({ media, seconds }, fail);
        setPreview(made);
      })
      .catch(fail);
    return () => {
      isOver = true;
      made?.close();
      setPreview(undefined);
      setProblem("");
    };
  }, [isUsed, media, seconds]);

  /** The same for as long as nobody would hear a difference. */
  const sounding = JSON.stringify([
    left,
    placed.map(({ id, fits, gain, isMono }) => [id, fits, gain, isMono]),
  ]);
  const change = useEffectEvent(async (preview: SeparatePreview) => {
    setProblem("");
    if (!(await preview.set(placed, left))) return;
    await preview.awaken();
    setReady(preview);
  });
  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => void change(preview), MOMENT_MS);
    return () => clearTimeout(timer);
  }, [preview, sounding]);
  // It goes on without being heard, so that it is there at once.
  useEffect(() => preview?.mute(!isWanted), [preview, isWanted]);

  useEffect(() => {
    if (!preview || !playing) return;
    let frame = 0;
    const tick = () => {
      preview.follow(now());
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      preview.pause();
    };
  }, [preview, playing, now]);
  const isReady = !!preview && ready === preview;
  useEffect(() => {
    if (!preview || !isReady || playing) return;
    const timer = setTimeout(() => preview.cue(time), MOMENT_MS);
    return () => clearTimeout(timer);
  }, [preview, isReady, playing, time]);
  return {
    problem,
    isReady: isReady && !problem,
    awaken: () => void preview?.awaken(),
  };
}
