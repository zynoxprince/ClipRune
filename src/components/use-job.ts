"use client";
import { useEffect, useRef, useState } from "react";
import { withTimeLeft, type Progress } from "@/lib/time-left";

export type JobOptions = {
  signal: AbortSignal;
  /** From 0 to 1. */
  onProgress: (share: number) => void;
};

/** Something that takes a while. There is only one of it at a time. */
export function useJob() {
  /** How far it is, while it goes on. */
  const [progress, setProgress] = useState<Progress>();
  const [failure, setFailure] = useState("");
  const running = useRef<AbortController>(null);
  useEffect(() => () => running.current?.abort(), []);

  /** Resolves to what came of it, or to nothing if that did not work out. */
  async function run<T>(
    job: (options: JobOptions) => Promise<T>,
  ): Promise<T | undefined> {
    const controller = new AbortController();
    const { signal } = controller;
    running.current?.abort();
    running.current = controller;
    setFailure("");
    setProgress({ share: 0 });
    try {
      return await job({ signal, onProgress: withTimeLeft(setProgress) });
    } catch (error) {
      if (!signal.aborted) setFailure((error as Error).message);
    } finally {
      if (running.current === controller) {
        running.current = null;
        setProgress(undefined);
      }
    }
  }
  return { progress, failure, run, cancel: () => running.current?.abort() };
}
