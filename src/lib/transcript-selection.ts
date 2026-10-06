import type { Cue } from "./types";

export type TranscriptSelection = {
  startId: string | null;
  endId: string | null;
};

export type TranscriptRange = {
  startId: string;
  endId: string;
  start: number;
  end: number;
  cues: Cue[];
  title: string;
};

/** Resolve stable caption IDs against the complete transcript, never a search page. */
export function resolveTranscriptSelection(
  cues: readonly Cue[],
  selection: TranscriptSelection,
  duration: number,
): TranscriptRange | null {
  if (
    !selection.startId ||
    !selection.endId ||
    !Number.isFinite(duration) ||
    duration <= 0
  )
    return null;
  const ordered = [...cues].sort((a, b) => a.start - b.start);
  const first = ordered.findIndex((cue) => cue.id === selection.startId);
  const last = ordered.findIndex((cue) => cue.id === selection.endId);
  // A deleted boundary must never silently expand or shift the selected clip.
  if (first < 0 || last < 0) return null;
  const selected = ordered.slice(
    Math.min(first, last),
    Math.max(first, last) + 1,
  );
  const start = Math.max(0, selected[0].start);
  const end = Math.min(
    duration,
    selected.reduce((latest, cue) => Math.max(latest, cue.end), start),
  );
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    return null;
  const opening = selected.find((cue) => cue.text.trim())?.text.trim() ?? "";
  const characters = Array.from(opening.replace(/\s+/g, " "));
  const title =
    characters.length > 80
      ? `${characters.slice(0, 79).join("").trimEnd()}…`
      : characters.join("") || "Transcript clip";
  return {
    startId: selected[0].id,
    endId: selected[selected.length - 1].id,
    start,
    end,
    cues: selected,
    title,
  };
}
