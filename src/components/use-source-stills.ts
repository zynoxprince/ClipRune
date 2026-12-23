"use client";
import { useEffect, useRef, useState } from "react";
import { createSource, readStill } from "@/lib/source-still";
import type { Clip } from "@/lib/types";

/** The longest side of a kept picture; enough for a card. */
const STILL_SIZE = 480;
/** Long lists of clips keep only this many pictures. */
export const MAX_STILLS = 60;

/** Pictures by source time; null marks a moment that could not be read. */
export type SourceStills = ReadonlyMap<number, HTMLCanvasElement | null>;

/** The moment that represents a clip: just after its first words. */
export const stillTime = (clip: Pick<Clip, "start" | "end">) =>
  Number((clip.start + Math.min(2, (clip.end - clip.start) / 4)).toFixed(2));

/**
 * Small pictures of the source at the given moments. They come from a second
 * video element, one at a time, so the preview's own playhead never moves.
 */
export function useSourceStills(
  sourceUrl: string | undefined,
  times: readonly number[],
  paused: boolean,
  {
    size = STILL_SIZE,
    keep = MAX_STILLS * 2,
  }: {
    /** The longest side of the pictures. */
    size?: number;
    /** How many of them, which has to be more than are ever asked for. */
    keep?: number;
  } = {},
): SourceStills {
  const [state, setState] = useState<{
    url?: string;
    stills: SourceStills;
  }>({ stills: new Map() });
  if (state.url !== sourceUrl) setState({ url: sourceUrl, stills: new Map() });
  const video = useRef<HTMLVideoElement | null>(null);
  useEffect(
    () => () => {
      video.current?.removeAttribute("src");
      video.current?.load();
      video.current = null;
    },
    [sourceUrl],
  );
  const { stills } = state;
  const next = times.find((time) => !stills.has(time));
  useEffect(() => {
    if (!sourceUrl || paused || next === undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const element = (video.current ??= createSource(sourceUrl));
      const picture = await readStill(
        element,
        next,
        size,
        controller.signal,
      ).catch(() => null);
      if (controller.signal.aborted) return;
      setState((current) => {
        if (current.url !== sourceUrl) return current;
        const kept = [...current.stills].slice(1 - keep);
        return { ...current, stills: new Map([...kept, [next, picture]]) };
      });
    }, 60);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [sourceUrl, paused, next, size, keep]);
  return stills;
}
