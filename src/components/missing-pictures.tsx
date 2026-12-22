"use client";
import { useEffect, useState } from "react";
import { withoutImage } from "@/lib/broll-store";
import { secondsOnScreen } from "@/lib/cutaways";
import type { Broll, Clip, Project } from "@/lib/types";

/** Warns before an export that some of its B-roll will not be there. */
export function MissingPictures({
  project: { id, broll },
  clips,
}: {
  project: Project;
  clips: readonly Clip[];
}) {
  const [missing, setMissing] = useState<Broll[]>([]);
  useEffect(() => {
    let current = true;
    withoutImage(id, broll ?? []).then(
      (items) => current && setMissing(items),
      // The export itself will tell if this browser has a problem.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [id, broll]);
  const count = missing.filter((item) =>
    clips.some((clip) => secondsOnScreen(clip, item) > 0),
  ).length;
  if (!count) return null;
  return (
    <p className="error-text">
      {count === 1
        ? "One B-roll picture is missing on this device. Your video is shown instead of it."
        : `${count} B-roll pictures are missing on this device. Your video is shown instead of them.`}
    </p>
  );
}
