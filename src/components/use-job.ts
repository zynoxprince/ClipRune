"use client";
import { useEffect, useRef, useState } from "react";

export type JobOptions = {
  signal: AbortSignal;
  /** From 0 to 1. */
  onProgress: (share: number) => void;
};

/** Something that takes a while. There is only one of it at a time. */
export function useJob() {
  /** How far it is, while it goes on. */
  const [share, setShare] = useState<number>();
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
    setShare(0);
    try {
      return await job({ signal, onProgress: setShare });
    } catch (error) {
      if (!signal.aborted) setFailure((error as Error).message);
    } finally {
      if (running.current === controller) {
        running.current = null;
        setShare(undefined);
      }
    }
  }
  return { share, failure, run, cancel: () => running.current?.abort() };
}
