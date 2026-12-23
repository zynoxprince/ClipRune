"use client";
import { useCallback, useEffect, useState } from "react";
import {
  keepChoices,
  readChoices,
  type RecordingChoices,
} from "@/lib/recording-choices";
import {
  subscribeRecordings,
  unusedRecordings,
  type StoredRecording,
} from "@/lib/recording-store";
import type { RecordingSession } from "@/lib/recording-session";

/** What was recorded here and is not in any project, the newest first. */
export function useUnusedRecordings(): StoredRecording[] {
  const [recordings, setRecordings] = useState<StoredRecording[]>([]);
  useEffect(() => {
    let last = 0;
    const load = () => {
      const own = ++last;
      unusedRecordings().then(
        (found) => {
          if (own === last) setRecordings(found);
        },
        // Without storage there is nothing to find.
        () => {},
      );
    };
    load();
    const unsubscribe = subscribeRecordings(load);
    return () => {
      last = -1;
      unsubscribe();
    };
  }, []);
  return recordings;
}

/** How somebody records, remembered for the next time. */
export function useRecordingChoices() {
  const [choices, setChoices] = useState(readChoices);
  const change = useCallback((changes: Partial<RecordingChoices>) => {
    setChoices((previous) => {
      const next = { ...previous, ...changes };
      keepChoices(next);
      return next;
    });
  }, []);
  return [choices, change] as const;
}

/** Cameras and microphones by name, which browsers tell once one is on. */
export function useDeviceList(on: boolean) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (!on) return;
    const media = navigator.mediaDevices;
    let over = false;
    const load = () =>
      void media.enumerateDevices().then(
        (found) => {
          if (!over) setDevices(found.filter(({ deviceId }) => deviceId));
        },
        () => {},
      );
    load();
    media.addEventListener("devicechange", load);
    return () => {
      over = true;
      media.removeEventListener("devicechange", load);
    };
  }, [on]);
  return devices;
}

/** Seconds that are recorded so far, for a clock. */
export function useRecordedSeconds(
  session: Pick<RecordingSession, "seconds">,
  running: boolean,
) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(
      () => setSeconds(Math.floor(session.seconds())),
      200,
    );
    return () => {
      clearInterval(timer);
      setSeconds(0);
    };
  }, [session, running]);
  return seconds;
}

/** How long recordings can get before this device is full, if it tells. */
export function useFreeSpace(): number | undefined {
  const [bytes, setBytes] = useState<number>();
  useEffect(() => {
    let over = false;
    void navigator.storage?.estimate?.().then(
      ({ quota, usage }) => {
        if (!over && quota !== undefined && usage !== undefined)
          setBytes(Math.max(0, quota - usage));
      },
      () => {},
    );
    return () => {
      over = true;
    };
  }, []);
  return bytes;
}
