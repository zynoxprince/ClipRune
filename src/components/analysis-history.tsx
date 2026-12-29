"use client";
import { useState } from "react";
import {
  Clock3,
  Copy,
  Download,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { AnalysisRun, Clip, Project } from "@/lib/types";
import { download, safeName } from "@/lib/media";
import { Dialog } from "./dialog";
export function AnalysisHistory({
  project,
  onClose,
  onRestore,
  onNotify,
  onDelete,
  activeRunId,
}: {
  project: Project;
  onClose: () => void;
  onRestore: (clips: Clip[]) => void;
  onNotify: (message: string) => void;
  onDelete: (id: string) => Promise<void>;
  activeRunId?: string;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  function downloadResult(run: AnalysisRun) {
    try {
      const archive = {
        application: "ClipRune",
        version: 1,
        kind: "analysis-result",
        exportedAt: new Date().toISOString(),
        project: {
          name: project.name,
          duration: project.duration,
          fileName: project.fileName,
        },
        run,
      };
      download(
        new Blob([JSON.stringify(archive, null, 2)], {
          type: "application/json",
        }),
        `${safeName(project.name)}.analysis-${safeName(run.id)}.json`,
      );
    } catch {
      onNotify("Could not download this result. Keep it saved and try again.");
    }
  }
  async function deleteResult(id: string) {
    if (deletingId || id === activeRunId) return;
    setDeletingId(id);
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
    } catch (error) {
      onNotify(
        error instanceof Error
          ? error.message
          : "Could not delete this result.",
      );
    } finally {
      setDeletingId(null);
    }
  }
  function copyLink(run: AnalysisRun) {
    const url = new URL(window.location.href);
    url.searchParams.set("project", project.id);
    url.searchParams.set("run", run.id);
    navigator.clipboard
      .writeText(url.href)
      .then(() =>
        onNotify(
          "Local project link copied. It opens in this browser on this device.",
        ),
      )
      .catch(() => onNotify("Could not access the clipboard."));
  }
  return (
    <Dialog title="Your AI notebook" onClose={onClose} wide>
      <p className="muted">
        Every analysis, saved with its model and results. Restore suggestions
        without paying for another generation.
      </p>
      {!project.analyses?.length ? (
        <div className="panel-empty">
          <Sparkles size={28} />
          <h3>Your next good idea starts here.</h3>
          <p>
            Choose Find clips, then With AI under “Where and how many”, to start
            your history.
          </p>
        </div>
      ) : (
        <div className="analysis-history">
          {[...project.analyses].reverse().map((run) => (
            <article key={run.id} id={`run-${run.id}`} className="analysis-run">
              <div className="analysis-run-heading">
                <span>
                  <Clock3 size={13} />
                  {new Date(run.createdAt).toLocaleString()}
                </span>
                <span className={`run-status run-${run.status}`}>
                  {run.status === "pending"
                    ? "Interrupted / pending"
                    : run.status}
                </span>
              </div>
              <h3>{run.model}</h3>
              <p>
                {run.focus || "Find compelling, self-contained moments"} ·{" "}
                {run.minDuration}–{run.maxDuration}s
              </p>
              {run.usage && (
                <div className="usage">
                  <span>{run.usage.promptTokens ?? "—"} input tokens</span>
                  <span>{run.usage.completionTokens ?? "—"} output tokens</span>
                  <span>
                    {run.usage.cost !== undefined
                      ? `$${run.usage.cost.toFixed(5)} reported cost`
                      : "Cost not reported"}
                  </span>
                </div>
              )}
              {run.error && <p className="error-text">{run.error}</p>}
              {run.clips.length > 0 && (
                <>
                  <ul>
                    {run.clips.map((c) => (
                      <li key={c.id}>{c.title}</li>
                    ))}
                  </ul>
                  <div className="button-row">
                    <button
                      className="button secondary compact"
                      onClick={() => onRestore(run.clips)}
                    >
                      <RefreshCw size={13} />
                      Restore suggestions
                    </button>
                    <button className="text-link" onClick={() => copyLink(run)}>
                      <Copy size={12} />
                      Copy local link
                    </button>
                  </div>
                </>
              )}
              <div className="button-row">
                <button
                  className="text-link"
                  onClick={() => downloadResult(run)}
                >
                  <Download size={13} />
                  Download result JSON
                </button>
                <button
                  className="text-link"
                  disabled={!!deletingId || activeRunId === run.id}
                  onClick={() => setConfirmDeleteId(run.id)}
                >
                  <Trash2 size={13} />
                  Delete saved result
                </button>
              </div>
              {activeRunId === run.id && (
                <p className="hint">
                  Let this analysis finish before deleting it.
                </p>
              )}
              {confirmDeleteId === run.id && (
                <div
                  className="storage-confirm"
                  role="group"
                  aria-label="Confirm deleting saved analysis"
                >
                  <p className="hint">
                    Delete this saved analysis? Your existing clips will remain.
                    Download its JSON first if you need a record. This cannot be
                    undone.
                  </p>
                  <div className="button-row">
                    <button
                      className="button danger compact"
                      disabled={!!deletingId || activeRunId === run.id}
                      onClick={() => void deleteResult(run.id)}
                    >
                      {deletingId === run.id ? "Deleting…" : "Confirm delete"}
                    </button>
                    <button
                      className="button secondary compact"
                      disabled={!!deletingId}
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Keep result
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <p className="hint">
        History stays on this device and is included in project backups. Result
        JSON archives are for reading outside ClipRune; to go on editing
        elsewhere, download a backup of the project. Provider-reported costs may
        be unavailable; check OpenRouter for your final bill.
      </p>
    </Dialog>
  );
}
