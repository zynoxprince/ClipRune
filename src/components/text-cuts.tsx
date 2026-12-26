"use client";
import { useMemo, useState } from "react";
import {
  cutPieces,
  foldRemoved,
  removedPieces,
  restorePieces,
  type ClipText,
} from "@/lib/text-cuts";
import { formatTime } from "@/lib/transcript";
import type { Clip, Project } from "@/lib/types";
import { RUN_UP, WordPicker, type PlaceInClip } from "./word-picker";

/** The words of a clip. Cutting one here cuts it from the video. */
export function TextCuts({
  project,
  clip,
  text,
  place: { time, playing, seek },
  onChange,
}: {
  project: Project;
  clip: Clip;
  text: ClipText;
  place: PlaceInClip;
  onChange: (changes: Partial<Clip>) => void;
}) {
  const { pieces, exact } = text;
  const { start, end, cuts } = clip;
  const removed = useMemo(
    () => removedPieces(text, { start, end, cuts }),
    [text, start, end, cuts],
  );
  const [opened, setOpened] = useState<number[]>([]);
  const { visible, folded } = useMemo(
    () => foldRemoved(removed, exact, opened),
    [removed, exact, opened],
  );
  /** The clip as it was when cutting more of it was refused. */
  const [refused, setRefused] = useState<Pick<Clip, "cuts"> | null>(null);

  function change(first: number, final: number, cut: boolean) {
    if (cut) {
      const cuts = cutPieces(clip, text, first, final);
      if (!cuts) {
        setRefused({ cuts: clip.cuts });
        return;
      }
      onChange({ cuts });
    } else onChange(restorePieces(clip, text, first, final, project));
    setRefused(null);
    // Play then starts just before the change, to hear how it sounds.
    if (!playing) seek(Math.max(start, pieces[first].start - RUN_UP));
  }
  return (
    <>
      <WordPicker
        project={project}
        pieces={pieces}
        chosen={removed}
        visible={visible}
        folds={{
          before: folded,
          label: (_, hidden) =>
            `Show ${hidden.toLocaleString("en-US")} more cut ${exact ? "words" : "sentences"}`,
          seconds: (first, hidden) =>
            formatTime(pieces[first - 1].end - pieces[first - hidden].start),
          onOpen: (first) => setOpened([...opened, first - 1]),
        }}
        exact={exact}
        purpose="cut"
        label={exact ? "Words in this clip" : "Sentences in this clip"}
        hint={
          exact
            ? "Press a word to cut it from the clip, and again to bring it back. Drag across words to cut a whole phrase."
            : "Press a sentence to cut it from the clip, and again to bring it back. Cutting single words needs a transcription that times every word."
        }
        time={time}
        playing={playing}
        onChange={change}
      />
      {refused && refused.cuts === cuts && (
        <p className="error-text" role="alert">
          That would leave nothing of this clip.
        </p>
      )}
    </>
  );
}
