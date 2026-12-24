"use client";
import { useMemo } from "react";
import { TextQuote } from "lucide-react";
import {
  chapterRows,
  chaptersIn,
  chaptersProblem,
  FEWEST_CHAPTERS,
  hasChapterRows,
  withChapterRows,
} from "@/lib/chapters";
import { outputDuration } from "@/lib/cuts";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import type { Clip, Project } from "@/lib/types";
import { CopyButton } from "./copy-button";
import styles from "./post-panel.module.css";

/** What a long clip is about from when on, to go into its caption. */
export function ClipChapters({
  project,
  clip,
  caption,
  readOnly,
  onChange,
}: {
  project: Project;
  clip: Clip;
  caption: string;
  readOnly: boolean;
  onChange: (caption: string) => void;
}) {
  const marks = useMemo(() => chaptersIn(project, clip), [project, clip]);
  // Nobody shows fewer, and most clips are about one thing.
  if (marks.length < FEWEST_CHAPTERS) return null;
  const rows = chapterRows(marks);
  const next = withChapterRows(caption, rows);
  const isThere = next === caption;
  const fits = next.length <= PROJECT_LIMITS.postCaptionCharacters;
  const isOld = !isThere && hasChapterRows(caption);
  return (
    <section className={styles.chapters} aria-label="Chapters in this clip">
      <h5>Chapters in this clip</h5>
      <p dir="auto">{rows}</p>
      <div className={styles.write}>
        <button
          className="button secondary"
          disabled={isThere || !fits || readOnly}
          onClick={() => onChange(next)}
        >
          <TextQuote size={14} aria-hidden="true" />{" "}
          {isThere
            ? "In the caption"
            : isOld
              ? "Update them"
              : "Add to caption"}
        </button>
        <CopyButton text={rows} label="Copy chapters" />
      </div>
      <p className="hint">
        {!fits
          ? "The caption is too long to add them."
          : (chaptersProblem(marks, outputDuration(clip), project) ??
            (isOld
              ? "The caption has other times or titles than this clip."
              : `${project.audioOnly ? "Spotify" : "YouTube"} shows them if they are in the caption.`))}
      </p>
    </section>
  );
}
