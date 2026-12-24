"use client";
import { useEffect, useState } from "react";
import { withoutImage } from "@/lib/broll-store";
import { cutawayWord, secondsOnScreen } from "@/lib/cutaways";
import type { Broll, Clip, Project } from "@/lib/types";

/** Warns before an export that some of its B-roll will not be there. */
export function MissingPictures({
  project: { id, broll },
  clips,
  onlyHeard = false,
}: {
  project: Project;
  clips: readonly Clip[];
  /** Nobody sees them, so only those matter that have a sound. */
  onlyHeard?: boolean;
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
  const needed = missing.filter(
    (item) =>
      (!onlyHeard || !!item.film?.volume) &&
      clips.some((clip) => secondsOnScreen(clip, item) > 0),
  );
  if (!needed.length) return null;
  const word = cutawayWord(needed);
  const isOne = needed.length === 1;
  return (
    <p className="error-text">
      {isOne
        ? `One B-roll ${word} is missing on this device.`
        : `${needed.length} B-roll ${word} are missing on this device.`}{" "}
      {onlyHeard
        ? `Nobody will hear ${isOne ? "it" : "them"}.`
        : `Your video is shown instead of ${isOne ? "it" : "them"}.`}
    </p>
  );
}
