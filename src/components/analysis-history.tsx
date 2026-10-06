"use client";
import { Clock3, Copy, RefreshCw, Sparkles } from "lucide-react";
import type { AnalysisRun, Clip, Project } from "@/lib/types";
import { Dialog } from "./dialog";
export function AnalysisHistory({
  project,
  onClose,
  onRestore,
  onNotify,
}: {
  project: Project;
  onClose: () => void;
  onRestore: (clips: Clip[]) => void;
  onNotify: (message: string) => void;
}) {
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
          <p>Use Find clips with AI to start your analysis history.</p>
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
            </article>
          ))}
        </div>
      )}
      <p className="hint">
        History stays on this device and is included in project backups.
        Provider-reported costs may be unavailable; check OpenRouter for your
        final bill.
      </p>
    </Dialog>
  );
}
