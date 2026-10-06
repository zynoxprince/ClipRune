"use client";
import { useRef, useState } from "react";
import { FileVideo, Upload, ArrowUpRight, FolderOpen } from "lucide-react";
import { Dialog } from "./dialog";
export function ImportDialog({
  onClose,
  onFile,
  onRestore,
  busy,
}: {
  onClose: () => void;
  onFile: (file: File) => void;
  onRestore: (file: File) => void;
  busy: boolean;
}) {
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
        to scroll past.
      </p>
      <button
        className={`drop-zone ${drag ? "dragging" : ""}`}
        disabled={busy}
        onClick={() => video.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          const f = e.dataTransfer.files[0];
          if (f && !busy) onFile(f);
        }}
      >
        <span className="upload-icon">
          <Upload size={25} />
        </span>
        <strong>
          {busy ? "Preparing your workspace…" : "Drop a video, or browse files"}
        </strong>
        <span>MP4, MOV, WebM · up to 500 MB</span>
        <span className="local-tag">
          <FileVideo size={13} /> Stays on your device
        </span>
      </button>
      <input
        ref={video}
        type="file"
        accept="video/*,.mp4,.mov,.webm,.m4v"
        className="sr-only"
        aria-label="Upload video"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
        }}
      />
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
          if (f) onRestore(f);
        }}
      />
    </Dialog>
  );
}
