"use client";
import { useMemo, useState } from "react";
import { ImageDown } from "lucide-react";
import { coverOf, saveCover, type CoverText } from "@/lib/cover";
import { download, safeName } from "@/lib/media";
import type { Clip, Project } from "@/lib/types";
import { FrameThumb, useRestingTime, type FrameSource } from "./frame-thumb";
import styles from "./post-panel.module.css";

/** Saves the picture at the playhead as the cover of a post. */
export function CoverMaker({
  project,
  clip,
  source,
  available,
  notify,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  clip: Clip;
  source: FrameSource;
  /** There is a video to take a picture from. */
  available: boolean;
  notify: (message: string) => void;
}) {
  const [text, setText] = useState<CoverText>({ title: true, captions: false });
  const [saving, setSaving] = useState(false);
  const time = useRestingTime(source);
  const cover = useMemo(
    () => coverOf(project, clip, time, text),
    [project, clip, time, text],
  );
  async function save() {
    setSaving(true);
    try {
      const image = await saveCover(
        source.videoRef.current,
        project,
        clip,
        source.time,
        text,
      );
      download(image, `${safeName(clip.title)} cover.jpg`);
      notify("Cover saved. Check your browser’s downloads.");
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "This cover could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className={styles.cover} aria-label="Cover image">
      <h4>Cover image</h4>
      {available ? (
        <div className={project.aspect === "16:9" ? styles.wide : undefined}>
          <FrameThumb
            project={cover.project}
            clip={cover.clip}
            time={time}
            source={source}
            height={360}
          />
          <div>
            <p className="hint">
              Shows the picture at the playhead. Move it to a good moment.
            </p>
            <label className="check-row">
              <input
                type="checkbox"
                checked={text.title}
                onChange={(event) =>
                  setText({ ...text, title: event.target.checked })
                }
              />
              Title on the cover
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={text.captions}
                onChange={(event) =>
                  setText({ ...text, captions: event.target.checked })
                }
              />
              Captions on the cover
            </label>
            <button
              className="button secondary"
              disabled={saving}
              onClick={() => void save()}
            >
              <ImageDown size={15} aria-hidden="true" /> Save cover
            </button>
          </div>
        </div>
      ) : (
        <p className="hint">Attach the source video to make a cover.</p>
      )}
    </section>
  );
}
