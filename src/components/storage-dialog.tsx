"use client";
import { useEffect, useEffectEvent, useState } from "react";
import {
  Download,
  HardDrive,
  LoaderCircle,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { Dialog } from "./dialog";
import { nameAdded } from "@/lib/added-sound";
import { loadProject, projectStorage, removeProjectMedia } from "@/lib/storage";
import { download, safeName } from "@/lib/media";
import { sourceWord, type Project } from "@/lib/types";
import { serializeProjectBackup } from "@/lib/project-backup";
import { fileSize } from "@/lib/file-size";
import type { OwnSound, Track } from "@/lib/music-store";
import { formatTime } from "@/lib/transcript";
import type { MusicLibrary } from "./use-music";
export function StorageDialog({
  activeProject,
  activeMedia,
  music,
  onOffline,
  onClose,
  onRemoved,
  onSaveError,
}: {
  activeProject?: Project | null;
  /** The video of that, which may not be stored yet. */
  activeMedia?: Blob;
  music: MusicLibrary;
  onOffline: () => void;
  onClose: () => void;
  onRemoved: (id: string) => void;
  onSaveError?: (error: unknown, id: string) => void;
}) {
  const [items, setItems] = useState<
    Awaited<ReturnType<typeof projectStorage>>
  >([]);
  const [estimate, setEstimate] = useState<StorageEstimate>();
  const [persistent, setPersistent] = useState<boolean>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  /** Nobody is kept here for longer than it takes to finish something. */
  const [leaving, setLeaving] = useState(false);
  const leave = useEffectEvent(onClose);
  useEffect(() => {
    if (leaving && !busy) leave();
  }, [leaving, busy]);
  const [confirm, setConfirm] = useState<string>();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let alive = true;
    Promise.all([
      projectStorage(),
      navigator.storage?.estimate?.().catch(() => undefined) ??
        Promise.resolve(undefined),
      navigator.storage?.persisted?.().catch(() => undefined) ??
        Promise.resolve(undefined),
    ])
      .then(([projects, usage, retained]) => {
        if (alive) {
          setItems(projects);
          setEstimate(usage);
          setPersistent(retained);
        }
      })
      .catch(() => {
        if (alive)
          setError(
            "Could not read browser storage. Back up your open project before closing this tab.",
          );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  /** Says what went wrong, also to somebody who was about to leave. */
  function fail(problem: string) {
    setLeaving(false);
    setError(problem);
  }
  async function remove(id: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const revision = items.find((item) => item.project.id === id)?.revision;
      if (activeProject?.id !== id && revision === undefined)
        throw new Error("Reload device storage before removing this video.");
      await removeProjectMedia(
        id,
        activeProject?.id === id ? undefined : revision,
      );
      onRemoved(id);
      setItems((previous) =>
        previous.map((item) =>
          item.project.id === id ? { ...item, videoBytes: 0 } : item,
        ),
      );
      setConfirm(undefined);
      setMessage(
        "Stored video removed. Your captions, clips, and other edits are still saved. Reattach the original video to export again.",
      );
      setEstimate(await navigator.storage?.estimate?.().catch(() => undefined));
    } catch (cause) {
      onSaveError?.(cause, id);
      fail(
        cause instanceof Error
          ? cause.message
          : "Could not remove the stored video. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  /** Gives somebody the file itself, which can be the only one there is. */
  async function save({ id, fileName }: Project) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      // What is open can be newer than what is stored.
      const media =
        (activeProject?.id === id && activeMedia) ||
        (await loadProject(id))?.media;
      if (!media) throw new Error("There is no copy to save anymore.");
      download(media, fileName);
    } catch (error) {
      fail(
        error instanceof Error ? error.message : "Could not read this file.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function protect() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!navigator.storage?.persist) {
        setMessage(
          "This browser does not offer persistent storage. Keep project backups and original videos.",
        );
        return;
      }
      const allowed = await navigator.storage.persist();
      setPersistent(allowed);
      setMessage(
        allowed
          ? "Persistent storage enabled. Your browser will avoid automatic eviction; clearing site data still removes projects."
          : "The browser did not grant persistent storage. Your projects remain available, but keep backups and original videos.",
      );
    } catch {
      fail("The browser could not change its storage policy.");
    } finally {
      setBusy(false);
    }
  }
  const rows =
    activeProject && !items.some((item) => item.project.id === activeProject.id)
      ? [
          { project: activeProject, videoBytes: 0, revision: undefined },
          ...items,
        ]
      : items;
  const videoBytes = items.reduce((n, item) => n + item.videoBytes, 0);
  return (
    <Dialog
      title="Storage on this device"
      wide
      onClose={() => setLeaving(true)}
    >
      <p className="muted">
        Your projects and copies of their videos live in this browser. Back up
        edits here, or free space by removing a copy while keeping its project.
      </p>
      <div className="storage-summary">
        <HardDrive size={24} />
        <div>
          <strong>{fileSize(videoBytes)} in stored videos</strong>
          <span>
            {estimate?.usage !== undefined
              ? `${fileSize(estimate.usage)} total site storage${estimate.quota ? ` of ${fileSize(estimate.quota)} estimated browser allowance` : ""}`
              : "Storage estimates unavailable"}
          </span>
        </div>
      </div>
      {estimate?.quota && estimate.usage !== undefined ? (
        <progress
          className="storage-meter"
          aria-label="Site storage used"
          max={estimate.quota}
          value={estimate.usage}
        />
      ) : null}
      <div className="storage-protection">
        <ShieldCheck size={17} />
        <span>
          {persistent
            ? "Persistent storage enabled"
            : "Keep a backup of important projects"}
        </span>
        {persistent === false && (
          <button
            className="text-link"
            disabled={busy}
            onClick={() => void protect()}
          >
            Request persistent storage
          </button>
        )}
      </div>
      {message && (
        <p className="hint" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="muted" role="status">
          <LoaderCircle size={16} className="spin" />
          Reading saved projects…
        </p>
      ) : !rows.length ? (
        <div className="panel-empty">
          <HardDrive size={28} />
          <h3>A little room for your next idea.</h3>
          <p>Imported videos and project edits will appear here.</p>
        </div>
      ) : (
        <div className="storage-projects">
          {rows.map((item) => {
            const isOpen = activeProject?.id === item.project.id;
            const project = isOpen ? activeProject : item.project;
            const source = sourceWord(project);
            return (
              <article className="storage-project" key={project.id}>
                <div>
                  <h3>{project.name}</h3>
                  <p>
                    {item.videoBytes
                      ? `${fileSize(item.videoBytes)} ${source} copy`
                      : project.demo
                        ? "Animated sample · no source video"
                        : `No ${source} copy stored`}{" "}
                    · {project.clips.length} clips
                  </p>
                </div>
                <div className="storage-actions">
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => {
                      try {
                        download(
                          new Blob([serializeProjectBackup(project)], {
                            type: "application/json",
                          }),
                          `${safeName(project.name)}.cliprune.json`,
                        );
                        setError("");
                      } catch (error) {
                        setError(
                          error instanceof Error
                            ? error.message
                            : "Could not create a backup.",
                        );
                      }
                    }}
                  >
                    <Download size={14} />
                    Back up edits
                  </button>
                  {(item.videoBytes > 0 || (isOpen && activeMedia)) && (
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => void save(project)}
                    >
                      <Download size={14} />
                      Save the {source}
                    </button>
                  )}
                  {item.videoBytes > 0 && (
                    <button
                      className="text-link"
                      disabled={busy}
                      onClick={() => {
                        setConfirm(project.id);
                        setMessage("");
                      }}
                    >
                      Remove {source} copy
                    </button>
                  )}
                </div>
                {confirm === project.id && (
                  <div className="storage-confirm">
                    <p>
                      Remove this browser’s {source} copy?{" "}
                      {nameAdded(project)
                        ? `No other file has ${nameAdded(project)} in it, so save the ${source} first.`
                        : "Keep the original file so you can reattach it later."}{" "}
                      Project edits will stay saved.
                    </p>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => setConfirm(undefined)}
                    >
                      Keep {source}
                    </button>
                    <button
                      className="button danger"
                      disabled={busy}
                      onClick={() => void remove(project.id)}
                    >
                      {busy ? "Removing…" : `Remove stored ${source}`}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {music.problem?.about === "storage" && (
        <p className="error-text" role="alert">
          {music.problem.text}
        </p>
      )}
      <StoredFiles
        title="Your music"
        files={music.tracks}
        question="Remove this track from this browser? Projects that use it will ask for the file again."
        onRemove={music.remove}
      />
      <StoredFiles
        title="Your sounds"
        files={music.sounds}
        question="Remove this sound from this browser? Projects that use it will ask for the file again."
        onRemove={music.remove}
      />
      <p className="hint">
        Backups contain edits and AI results, not the original video, music or
        API keys. Clearing browser data removes local projects even with
        persistent storage enabled.
      </p>
      <button className="text-link" disabled={busy} onClick={onOffline}>
        <WifiOff size={14} /> See what ClipRune itself keeps to work offline
      </button>
    </Dialog>
  );
}

/** Files that somebody has added for the sound of their clips. */
function StoredFiles({
  title,
  files = [],
  question,
  onRemove,
}: {
  title: string;
  files?: readonly (Track | OwnSound)[];
  /** Asked before one of them is removed. */
  question: string;
  onRemove: (id: string) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState<string>();
  if (!files.length) return null;
  return (
    <section className="storage-music" aria-label={title}>
      <h3>{title}</h3>
      {files.map((file) => (
        <article className="storage-project" key={file.id}>
          <div className="storage-track">
            <h3>{file.name}</h3>
            <span>
              {formatTime(file.to - file.from)} · {fileSize(file.bytes)}
            </span>
            <button
              className="text-link"
              aria-label={`Remove ${file.name}`}
              onClick={() => setConfirm(file.id)}
            >
              Remove
            </button>
          </div>
          {confirm === file.id && (
            <div className="storage-confirm">
              <p>{question}</p>
              <button
                className="button secondary"
                onClick={() => setConfirm(undefined)}
              >
                Keep it
              </button>
              <button
                className="button danger"
                onClick={() => void onRemove(file.id)}
              >
                Remove it
              </button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
