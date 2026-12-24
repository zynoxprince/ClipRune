"use client";
import { useId, useState } from "react";
import { FileText } from "lucide-react";
import { nameOfLanguage } from "@/lib/caption-languages";
import {
  clipLanguages,
  fileLanguage,
  serializeClipSubtitles,
} from "@/lib/clip-subtitles";
import { download, safeName } from "@/lib/media";
import { clipTranscript } from "@/lib/plain-transcript";
import type { CaptionLanguage, Clip, Project } from "@/lib/types";
import styles from "./caption-files.module.css";

/** Captions of a clip as files, in every language that they are there in. */
export function CaptionFiles({
  project,
  clip,
}: {
  project: Project;
  clip: Clip;
}) {
  const id = useId();
  const [chosen, setChosen] = useState<CaptionLanguage>();
  const languages = clipLanguages(project, clip);
  const files = [
    {
      type: "srt",
      name: "SRT captions",
      content: () => serializeClipSubtitles(project, clip, false, chosen),
    },
    {
      type: "vtt",
      name: "VTT captions",
      content: () => serializeClipSubtitles(project, clip, true, chosen),
    },
    {
      type: "txt",
      name: "Text",
      content: () => clipTranscript(project, clip, chosen),
    },
  ];
  return (
    <>
      <h4>Take your captions with you</h4>
      {languages.length > 0 && (
        <div className={styles.language}>
          <label htmlFor={id}>In which language</label>
          <select
            id={id}
            value={chosen ?? ""}
            onChange={(event) =>
              setChosen((event.target.value || undefined) as typeof chosen)
            }
          >
            <option value="">As in the video</option>
            {languages.map((language) => (
              <option key={language} value={language}>
                {nameOfLanguage(language)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className={styles.files}>
        {files.map(({ type, name, content }) => (
          <button
            key={type}
            disabled={!project.cues.length}
            className="button secondary"
            onClick={() =>
              download(
                new Blob([content()], { type: "text/plain;charset=utf-8" }),
                [
                  safeName(clip.title),
                  ...(chosen ? [fileLanguage(project, chosen)] : []),
                  type,
                ].join("."),
              )
            }
          >
            <FileText size={15} aria-hidden="true" />
            {name}
          </button>
        ))}
      </div>
    </>
  );
}
