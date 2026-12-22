"use client";
import { useEffect, useRef, useState } from "react";
import type { Clip } from "@/lib/types";

/** The longest side of a kept picture; enough for a card. */
const STILL_SIZE = 480;
/** Long lists of clips keep only this many pictures. */
export const MAX_STILLS = 60;
const SEEK_TIMEOUT = 8000;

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

function createSource(url: string) {
  const element = document.createElement("video");
  element.muted = true;
  element.playsInline = true;
  element.preload = "auto";
  element.src = url;
  return element;
}

async function readStill(
  video: HTMLVideoElement,
  time: number,
  size: number,
  signal: AbortSignal,
): Promise<HTMLCanvasElement | null> {
  if (video.error) return null;
  if (video.readyState < HTMLMediaElement.HAVE_METADATA)
    await settled(video, "loadedmetadata", signal);
  const target = Math.min(time, Math.max(0, video.duration - 0.05));
  // Setting the same time again would never report another seek.
  if (
    Math.abs(video.currentTime - target) > 0.001 ||
    video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
  ) {
    const seeked = settled(video, "seeked", signal);
    video.currentTime = target;
    await seeked;
    // That was an earlier seek, which nobody waits for any more.
    while (video.seeking) await settled(video, "seeked", signal);
  }
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height) return null;
  const scale = Math.min(1, size / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function settled(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      video.removeEventListener(event, onEvent);
      video.removeEventListener("error", onError);
      signal.removeEventListener("abort", onError);
      if (error) reject(error);
      else resolve();
    };
    const onEvent = () => finish();
    const onError = () => finish(new Error("This moment could not be read."));
    const timer = setTimeout(onError, SEEK_TIMEOUT);
    video.addEventListener(event, onEvent);
    video.addEventListener("error", onError);
    signal.addEventListener("abort", onError);
  });
}
