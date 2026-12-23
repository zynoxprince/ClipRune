"use client";
import { useRef, useState } from "react";
import {
  FileVideo,
  Upload,
  ArrowUpRight,
  FolderOpen,
  Link2,
  Video,
} from "lucide-react";
import { SOUND_FILES, VIDEO_FILES } from "@/lib/dropped-file";
import { USUAL_STYLE } from "@/lib/starting-style";
import { Dialog } from "./dialog";
import { StartingStyle } from "./starting-style";
import type { StyleTools } from "./use-styles";
export function ImportDialog({
  onClose,
  onFiles,
  onRecord,
  onRestore,
  onLink,
  onCancelLink,
  linkProgress,
  styles,
  busy,
}: {
  onClose: () => void;
  /** Several of them become one project. */
  onFiles: (files: File[]) => void;
  /** Somebody has no video yet. */
  onRecord: () => void;
  onRestore: (file: File) => void;
  onLink: (url: string) => void;
  onCancelLink: () => void;
  /** Set while a link is downloading. */
  linkProgress: { loaded: number; total?: number } | null;
  styles: StyleTools;
  busy: boolean;
}) {
  const [link, setLink] = useState("");
  const downloading = linkProgress !== null;
  const mb = (bytes: number) =>
    (bytes / (1024 * 1024)).toFixed(bytes > 1e8 ? 0 : 1);
  const video = useRef<HTMLInputElement>(null),
    project = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  return (
    <Dialog
      title="Every great clip starts here"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p className="muted">
        Bring a conversation, a tutorial, a story. Make the best part impossible
        to scroll past. A podcast without video gets its cover art and a moving
        sound wave.
      </p>
      <button
        className={`drop-zone ${drag ? "dragging" : ""}`}
        disabled={busy || downloading}
        onClick={() => video.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const files = [...e.dataTransfer.files];
          if (files.length && !busy) onFiles(files);
        }}
      >
        <span className="upload-icon">
          <Upload size={25} />
        </span>
        <strong>
          {busy
            ? "Preparing your workspace…"
            : "Drop videos or podcasts, or browse files"}
        </strong>
        <span>MP4, MOV, WebM, MP3, M4A, WAV · up to 8 GB</span>
        <span className="local-tag">
          <FileVideo size={13} /> Stays on your device
        </span>
      </button>
      <input
        ref={video}
        type="file"
        multiple
        accept={`${VIDEO_FILES},${SOUND_FILES}`}
        className="sr-only"
        aria-label="Upload video"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          // Choosing the same file again has to count as well.
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      {/* Whoever starts out has enough to choose already. */}
      {(styles.own.length > 0 || styles.starting !== USUAL_STYLE) && (
        <StartingStyle tools={styles} />
      )}
      <button
        className="button secondary full"
        disabled={busy || downloading}
        onClick={onRecord}
      >
        <Video size={16} /> Or record something new
      </button>
      <form
        className="link-import"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim() && !busy && !downloading) onLink(link);
        }}
      >
        <label className="field-label" htmlFor="video-link">
          Or paste a link to a video or sound file
        </label>
        <div className="input-action">
          <Link2 size={16} />
          <input
            id="video-link"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://example.com/talk.mp4"
            value={link}
            disabled={busy || downloading}
            onChange={(e) => setLink(e.target.value)}
          />
          <button
            type="submit"
            className="button secondary compact"
            disabled={busy || downloading || !link.trim()}
          >
            Import link
          </button>
        </div>
        {downloading ? (
          <div className="export-progress" role="status">
            <div className="progress-track">
              <div
                style={{
                  width: `${linkProgress.total ? Math.min(100, (linkProgress.loaded / linkProgress.total) * 100) : 8}%`,
                }}
              />
            </div>
            <div>
              <span>
                Downloading {mb(linkProgress.loaded)} MB
                {linkProgress.total ? ` of ${mb(linkProgress.total)} MB` : ""}…
              </span>
              <button
                type="button"
                className="text-link"
                onClick={onCancelLink}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <p className="hint">
            Works with direct file links (ending in .mp4, .webm or .mp3) from
            hosts that allow downloads, up to 2 GB. YouTube and social links are
            web pages: download your own video from YouTube Studio and drop the
            file above, or add a download service you run in AI settings.
          </p>
        )}
      </form>
      <div className="import-footer">
        <span>Picking up where you left off?</span>
        <button
          disabled={busy}
          className="text-link"
          onClick={() => project.current?.click()}
        >
          <FolderOpen size={15} /> Open project file <ArrowUpRight size={14} />
        </button>
      </div>
      <input
        ref={project}
        className="sr-only"
        type="file"
        accept=".json"
        aria-label="Restore project file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onRestore(f);
        }}
      />
    </Dialog>
  );
}
