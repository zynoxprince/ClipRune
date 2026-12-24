"use client";
import { useEffect, useRef, useState } from "react";
import { Download, Languages, LoaderCircle, Trash2 } from "lucide-react";
import { Dialog } from "./dialog";
import { reach } from "@/lib/connection";
import { inOtherWords } from "@/lib/speakers";
import {
  LANGUAGES,
  nextTranslationBatch,
  parseTranslation,
  sameCaptionSource,
} from "@/lib/translation";
import { uid, type Cue, type Project, type TranslationRun } from "@/lib/types";
import { download, safeName } from "@/lib/media";
export function TranslationDialog({
  project,
  apiKey,
  initialRunId,
  model,
  onClose,
  onSettings,
  onSave,
  onReserve,
  onRelease,
  onApply,
  onDelete,
}: {
  project: Project;
  apiKey: string;
  initialRunId?: string;
  model: string;
  onClose: () => void;
  onSettings: () => void;
  onSave: (run: TranslationRun) => Promise<void>;
  onReserve: (runId: string, bytes: number) => void;
  onRelease: (runId: string) => void;
  onApply: (cues: Cue[]) => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const [language, setLanguage] = useState<string>("Spanish");
  const [selected, setSelected] = useState<string | undefined>(
    project.translations?.find((r) => r.id === initialRunId)?.id ??
      project.translations?.at(-1)?.id,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linkStatus, setLinkStatus] = useState("");
  const [volatileRun, setVolatileRun] = useState<TranslationRun>();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const active = useRef(false);
  const reservedRunId = useRef<string | null>(null);
  const releaseOnUnmount = useRef(onRelease);
  const run =
    volatileRun?.id === selected
      ? volatileRun
      : project.translations?.find((r) => r.id === selected);
  useEffect(() => {
    releaseOnUnmount.current = onRelease;
  }, [onRelease]);
  useEffect(
    () => () => {
      controller.current?.abort();
      if (reservedRunId.current) {
        releaseOnUnmount.current(reservedRunId.current);
        reservedRunId.current = null;
      }
    },
    [],
  );
  async function translate(existing?: TranslationRun) {
    if (active.current || deleting) return;
    setConfirmDeleteId(null);
    setError("");
    if (!apiKey) {
      onSettings();
      return;
    }
    if (
      !existing &&
      (!project.cues.length ||
        project.cues.length > 500 ||
        project.cues.some((c) => !c.text.trim() || c.text.length > 4000) ||
        project.cues.reduce((n, c) => n + c.text.length, 0) > 50000 ||
        new Set(project.cues.map((c) => c.id)).size !== project.cues.length)
    ) {
      setError(
        "Use 1–500 nonempty captions, up to 4,000 characters each and 50,000 characters total. Shorten long captions first.",
      );
      return;
    }
    let current: TranslationRun = existing
      ? { ...existing, status: "pending", error: undefined }
      : {
          id: uid(),
          createdAt: Date.now(),
          model,
          language,
          source: project.cues.map((c) => ({ ...c })),
          translated: [],
          status: "pending",
        };
    const abort = new AbortController();
    controller.current = abort;
    active.current = true;
    setBusy(true);
    setSelected(current.id);
    setVolatileRun(current);
    try {
      await onSave(current);
      while (current.translated.length < current.source.length) {
        abort.signal.throwIfAborted();
        const cues = nextTranslationBatch(current.source, current.translated);
        if (!cues.length)
          throw new Error(
            "A caption is too long to translate. Shorten it and start a new translation.",
          );
        // Reserve the largest valid response before a paid request starts.
        // 4,000 UTF-16 characters can occupy 24,000 escaped JSON bytes; IDs,
        // structure, status and bounded errors fit in the remaining allowance.
        onReserve(current.id, cues.length * 25_000 + 16 * 1024);
        reservedRunId.current = current.id;
        const answer = fetch("/api/translate", {
          method: "POST",
          signal: abort.signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: current.model,
            language: current.language,
            cues,
          }),
        });
        const response = await reach(answer, "the server of this studio");
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error || "Translation failed.");
        const translated = parseTranslation(
          JSON.stringify({ cues: result.cues }),
          cues,
        );
        current = {
          ...current,
          translated: [...current.translated, ...translated],
          cost:
            typeof result.cost === "number" &&
            Number.isFinite(result.cost) &&
            result.cost >= 0
              ? (current.cost ?? 0) + result.cost
              : current.cost,
        };
        setVolatileRun(current);
        await onSave(current);
        // Keep the final batch's reservation until its complete status is saved.
        if (current.translated.length < current.source.length) {
          onRelease(current.id);
          reservedRunId.current = null;
        }
      }
      abort.signal.throwIfAborted();
      current = { ...current, status: "complete" };
      setVolatileRun(current);
      await onSave(current);
    } catch (e) {
      const message = (
        e instanceof Error ? e.message : "Translation could not finish."
      ).slice(0, 2000);
      current = {
        ...current,
        status: abort.signal.aborted ? "cancelled" : "error",
        error: abort.signal.aborted ? undefined : message,
      };
      setVolatileRun(current);
      try {
        await onSave(current);
      } catch {
        setError(
          "Could not save translation on this device. Download this translation JSON before leaving or selecting another result to keep every completed caption.",
        );
      }
    } finally {
      if (reservedRunId.current === current.id) {
        onRelease(current.id);
        reservedRunId.current = null;
      }
      if (controller.current === abort) controller.current = null;
      active.current = false;
      setBusy(false);
    }
  }
  function downloadResult(result: TranslationRun) {
    try {
      const archive = {
        application: "ClipRune",
        version: 1,
        kind: "translation-result",
        exportedAt: new Date().toISOString(),
        project: {
          name: project.name,
          duration: project.duration,
          fileName: project.fileName,
        },
        run: result,
      };
      download(
        new Blob([JSON.stringify(archive, null, 2)], {
          type: "application/json",
        }),
        `${safeName(project.name)}.${safeName(result.language)}-${safeName(result.id)}.translation.json`,
      );
    } catch {
      setError(
        "Could not download this translation. Keep this dialog open and try again.",
      );
    }
  }
  async function deleteResult(id: string) {
    if (active.current || deleting) return;
    setDeleting(true);
    try {
      await onDelete(id);
      setVolatileRun(undefined);
      setSelected(
        project.translations?.filter((saved) => saved.id !== id).at(-1)?.id,
      );
      setConfirmDeleteId(null);
      setError("");
      setLinkStatus("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not delete this translation.",
      );
    } finally {
      setDeleting(false);
    }
  }
  const translatedCues = run?.source.map((c) => ({
    ...c,
    text: run.translated.find((t) => t.id === c.id)?.text ?? c.text,
  }));
  const matchesOriginal = !!run && sameCaptionSource(project.cues, run.source);
  const matchesTranslated =
    !!translatedCues && sameCaptionSource(project.cues, translatedCues);
  return (
    <Dialog
      title="Translate captions"
      wide
      onClose={() => {
        if (active.current) {
          controller.current?.abort();
          return;
        }
        onClose();
      }}
    >
      <p className="muted">
        Translate the words while keeping their timing. Your caption text is
        sent to OpenRouter using your key. Review the result before applying;
        voice audio stays unchanged.
      </p>
      <div className="translation-controls">
        <div>
          <label className="field-label" htmlFor="translation-language">
            Translate into
          </label>
          <select
            id="translation-language"
            disabled={busy || deleting}
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l === "Hinglish" ? "Hinglish (Hindi in Latin letters)" : l}
              </option>
            ))}
          </select>
        </div>
        <button
          className="button primary"
          disabled={busy || deleting}
          onClick={() => void translate()}
        >
          <Languages size={16} />
          New translation
        </button>
      </div>
      <p className="hint">
        Using {model}. Completed batches are saved locally. Up to 500 captions
        per translation; the latest 10 translations are retained.
      </p>
      {!!project.translations?.length && (
        <>
          <label className="field-label" htmlFor="translation-history">
            Saved translations
          </label>
          <select
            id="translation-history"
            disabled={busy || deleting}
            value={selected ?? ""}
            onChange={(e) => {
              setSelected(e.target.value);
              setVolatileRun(undefined);
              setError("");
              setConfirmDeleteId(null);
              setLinkStatus("");
            }}
          >
            {[...project.translations].reverse().map((r) => (
              <option key={r.id} value={r.id}>
                {r.language} · {new Date(r.createdAt).toLocaleString()} ·{" "}
                {r.translated.length}/{r.source.length}
              </option>
            ))}
          </select>
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {run && (
        <>
          <div className="translation-status" role="status">
            {busy && <LoaderCircle size={16} className="spin" />}
            {run.translated.length} of {run.source.length} captions translated
            into {run.language}
            {run.cost !== undefined &&
              ` · $${run.cost.toFixed(4)} reported cost`}
          </div>
          {run.error && (
            <p className="error-text" role="alert">
              {run.error}
            </p>
          )}
          <p className="hint">
            {run.model} · Completed requests may incur charges, including
            interrupted requests. Resuming only requests captions without saved
            results.
          </p>
          <button
            className="text-link"
            onClick={() => {
              const url = new URL(window.location.href);
              url.searchParams.set("project", project.id);
              url.searchParams.delete("run");
              url.searchParams.set("translation", run.id);
              navigator.clipboard
                .writeText(url.href)
                .then(() =>
                  setLinkStatus(
                    "Link copied. It opens in this browser on this device.",
                  ),
                )
                .catch(() => setLinkStatus("Could not copy the link."));
            }}
          >
            Copy local translation link
          </button>
          {linkStatus && (
            <p className="hint" role="status">
              {linkStatus}
            </p>
          )}
          <div className="button-row">
            <button className="text-link" onClick={() => downloadResult(run)}>
              <Download size={13} />
              Download translation JSON
            </button>
            {project.translations?.some((saved) => saved.id === run.id) && (
              <button
                className="text-link"
                disabled={busy || deleting}
                onClick={() => setConfirmDeleteId(run.id)}
              >
                <Trash2 size={13} />
                Delete saved result
              </button>
            )}
          </div>
          <p className="hint">
            Translation JSON includes the original captions and every completed
            translation for reading outside ClipRune. Use project Backup to
            restore editable projects.
          </p>
          {confirmDeleteId === run.id && (
            <div
              className="storage-confirm"
              role="group"
              aria-label="Confirm deleting saved translation"
            >
              <p className="hint">
                Delete this saved translation? Captions already applied to your
                project will remain. Download its JSON first if you need the
                originals or translated results. This cannot be undone.
              </p>
              <div className="button-row">
                <button
                  className="button danger compact"
                  disabled={busy || deleting}
                  onClick={() => void deleteResult(run.id)}
                >
                  {deleting ? "Deleting…" : "Confirm delete"}
                </button>
                <button
                  className="button secondary compact"
                  disabled={deleting}
                  onClick={() => setConfirmDeleteId(null)}
                >
                  Keep result
                </button>
              </div>
            </div>
          )}
          <div className="translation-review">
            {run.source.map((c) => (
              <div className="translation-row" key={c.id}>
                <p dir="auto">{c.text}</p>
                <p dir="auto">
                  {run.translated.find((t) => t.id === c.id)?.text ??
                    "Waiting for translation…"}
                </p>
              </div>
            ))}
          </div>
          {!matchesOriginal && !matchesTranslated && (
            <p className="hint">
              Your captions have changed since this translation started. Undo
              those edits before applying this version, or start a new
              translation.
            </p>
          )}
          <div className="dialog-actions">
            {busy ? (
              <button
                className="button secondary"
                disabled={deleting}
                onClick={() => controller.current?.abort()}
              >
                Stop translation
              </button>
            ) : (
              <>
                {run.translated.length < run.source.length && (
                  <button
                    className="button secondary"
                    disabled={deleting}
                    onClick={() => void translate(run)}
                  >
                    Resume translation
                  </button>
                )}
                {matchesTranslated && !matchesOriginal && (
                  <button
                    className="button secondary"
                    disabled={deleting}
                    onClick={() =>
                      onApply(inOtherWords(project.cues, run.source))
                    }
                  >
                    Restore original captions
                  </button>
                )}
                <button
                  className="button primary"
                  disabled={
                    deleting ||
                    !matchesOriginal ||
                    run.translated.length !== run.source.length
                  }
                  onClick={() =>
                    translatedCues &&
                    onApply(inOtherWords(project.cues, translatedCues))
                  }
                >
                  Apply translated captions
                </button>
              </>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}
