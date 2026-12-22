"use client";
import { useEffect, useState } from "react";
import { Download, HardDrive, LoaderCircle, ShieldCheck } from "lucide-react";
import { Dialog } from "./dialog";
import { projectStorage, removeProjectMedia } from "@/lib/storage";
import { download, safeName } from "@/lib/media";
import type { Project } from "@/lib/types";
import { serializeProjectBackup } from "@/lib/project-backup";
import { formatTime } from "@/lib/transcript";
import type { MusicLibrary } from "./use-music";
function bytes(value: number) {
  return value >= 1024 ** 3
    ? `${(value / 1024 ** 3).toFixed(1)} GB`
    : value >= 1024 ** 2
      ? `${(value / 1024 ** 2).toFixed(1)} MB`
      : `${Math.ceil(value / 1024)} KB`;
}
export function StorageDialog({
  activeProject,
  music,
  onClose,
  onRemoved,
  onSaveError,
}: {
  activeProject?: Project | null;
  music: MusicLibrary;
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
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not remove the stored video. Try again.",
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
      setError("The browser could not change its storage policy.");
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
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p className="muted">
        Your projects and video copies live in this browser. Back up edits here,
        or free space by removing a video copy while keeping its project.
      </p>
      <div className="storage-summary">
        <HardDrive size={24} />
        <div>
          <strong>{bytes(videoBytes)} in stored videos</strong>
          <span>
            {estimate?.usage !== undefined
              ? `${bytes(estimate.usage)} total site storage${estimate.quota ? ` of ${bytes(estimate.quota)} estimated browser allowance` : ""}`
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
            const project =
              activeProject?.id === item.project.id
                ? activeProject
                : item.project;
            return (
              <article className="storage-project" key={project.id}>
                <div>
                  <h3>{project.name}</h3>
                  <p>
                    {item.videoBytes
                      ? `${bytes(item.videoBytes)} video copy`
                      : project.demo
                        ? "Animated sample · no source video"
                        : "No video copy stored"}{" "}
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
                  {item.videoBytes > 0 && (
                    <button
                      className="text-link"
                      disabled={busy}
                      onClick={() => {
                        setConfirm(project.id);
                        setMessage("");
                      }}
                    >
                      Remove video copy
                    </button>
                  )}
                </div>
                {confirm === project.id && (
                  <div className="storage-confirm">
                    <p>
                      Remove this browser’s video copy? Keep the original file
                      so you can reattach it later. Project edits will stay
                      saved.
                    </p>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => setConfirm(undefined)}
                    >
                      Keep video
                    </button>
                    <button
                      className="button danger"
                      disabled={busy}
                      onClick={() => void remove(project.id)}
                    >
                      {busy ? "Removing…" : "Remove stored video"}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      <StoredMusic library={music} />
      <p className="hint">
        Backups contain edits and AI results, not the original video, music or
        API keys. Clearing browser data removes local projects even with
        persistent storage enabled.
      </p>
    </Dialog>
  );
}

function StoredMusic({
  library: { tracks = [], error, remove },
}: {
  library: MusicLibrary;
}) {
  const [confirm, setConfirm] = useState<string>();
  if (!tracks.length) return null;
  return (
    <section className="storage-music" aria-label="Your music">
      <h3>Your music</h3>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {tracks.map((track) => (
        <article className="storage-project" key={track.id}>
          <div className="storage-track">
            <h3>{track.name}</h3>
            <span>
              {formatTime(track.to - track.from)} · {bytes(track.bytes)}
            </span>
            <button
              className="text-link"
              aria-label={`Remove ${track.name}`}
              onClick={() => setConfirm(track.id)}
            >
              Remove
            </button>
          </div>
          {confirm === track.id && (
            <div className="storage-confirm">
              <p>
                Remove this track from this browser? Projects that use it will
                ask for the file again.
              </p>
              <button
                className="button secondary"
                onClick={() => setConfirm(undefined)}
              >
                Keep it
              </button>
              <button
                className="button danger"
                onClick={() => void remove(track.id)}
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
