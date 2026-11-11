"use client";
import { outputDuration } from "@/lib/cuts";
import { useMemo, useRef, useState } from "react";
import {
  Clock3,
  FileText,
  Plus,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { type Project, type Clip, type Cue, uid } from "@/lib/types";
import { formatTime, splitCue, reflowCues } from "@/lib/transcript";
import { PROJECT_LIMITS, transcriptLimitError } from "@/lib/project-limits";
import {
  resolveTranscriptSelection,
  type TranscriptSelection,
} from "@/lib/transcript-selection";
import selectionStyles from "./transcript-selection.module.css";
type ClipPanelProps = {
  project: Project;
  time: number;
  selectedId: string | null;
  tab: "clips" | "transcript";
  setTab: (tab: "clips" | "transcript") => void;
  selectClip: (clip: Clip) => void;
  newClip: () => void;
  seek: (time: number) => void;
  update: (changes: Partial<Project>) => void;
  onAnalyze: () => void;
  onTranscript: () => void;
  onTranslate: () => void;
  onCreateClip?: (start: number, end: number, title: string) => void | boolean;
};
export function ClipPanel({
  project,
  time,
  selectedId,
  tab,
  setTab,
  selectClip,
  newClip,
  seek,
  update,
  onAnalyze,
  onTranscript,
  onTranslate,
  onCreateClip,
}: ClipPanelProps) {
  const [transcriptSearch, setTranscriptSearch] = useState("");
  const [transcriptError, setTranscriptError] = useState("");
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState<TranscriptSelection>({
    startId: null,
    endId: null,
  });
  const transcriptList = useRef<HTMLDivElement>(null);
  const range = useMemo(
    () => resolveTranscriptSelection(project.cues, selection, project.duration),
    [project.cues, project.duration, selection],
  );
  const selectedCueIds = useMemo(
    () => new Set(range?.cues.map((cue) => cue.id)),
    [range],
  );
  const startCue = project.cues.find(
    (cue) => cue.id === (range?.startId ?? selection.startId),
  );
  const endCue = project.cues.find(
    (cue) => cue.id === (range?.endId ?? selection.endId),
  );
  const selectionMessage = range
    ? `${formatTime(range.start, true)} – ${formatTime(range.end, true)} · ${range.cues.length} ${range.cues.length === 1 ? "caption" : "captions"}`
    : startCue
      ? `Start set at ${formatTime(startCue.start, true)}. Choose an End caption.`
      : endCue
        ? `End set at ${formatTime(endCue.end, true)}. Choose a Start caption.`
        : selection.startId || selection.endId
          ? "The selected captions were removed. Choose Start and End again."
          : "Choose Start and End on any captions to make a clip.";
  function setBoundary(boundary: "startId" | "endId", cueId: string) {
    setSelection({
      startId: startCue?.id ?? null,
      endId: endCue?.id ?? null,
      [boundary]: cueId,
    });
  }
  const matches = useMemo(() => {
    const query = transcriptSearch.trim().toLowerCase();
    return project.cues
      .map((cue, index) => ({ cue, index }))
      .filter(({ cue }) => !query || cue.text.toLowerCase().includes(query));
  }, [project.cues, transcriptSearch]);
  const pageCount = Math.max(1, Math.ceil(matches.length / 50));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleCues = matches.slice(currentPage * 50, currentPage * 50 + 50);
  const currentCueIndex = matches.findIndex(
    ({ cue }) => time >= cue.start && time < cue.end,
  );
  function goToPage(next: number) {
    setPage(Math.max(0, Math.min(next, pageCount - 1)));
    if (transcriptList.current) transcriptList.current.scrollTop = 0;
  }
  function updateCues(cues: Cue[]) {
    const error = transcriptLimitError(cues);
    if (error) {
      setTranscriptError(error);
      return;
    }
    setTranscriptError("");
    update({ cues });
  }
  return (
    <section className="content-panel">
      <div className="panel-tabs">
        <button
          className={tab === "clips" ? "active" : ""}
          aria-pressed={tab === "clips"}
          onClick={() => setTab("clips")}
        >
          <Scissors size={15} />
          Clips <span>{project.clips.length}</span>
        </button>
        <button
          className={tab === "transcript" ? "active" : ""}
          aria-pressed={tab === "transcript"}
          onClick={() => setTab("transcript")}
        >
          <FileText size={15} />
          Transcript
        </button>
      </div>
      {tab === "clips" ? (
        <>
          <div className="panel-toolbar">
            <button
              className="button primary full"
              disabled={!project.cues.length}
              onClick={() => onAnalyze()}
            >
              <Sparkles size={16} /> Find clips with AI
            </button>
            <button className="text-link centered" onClick={newClip}>
              <Plus size={14} /> Create a clip manually
            </button>
          </div>
          <div className="clip-list">
            {project.clips.length === 0 ? (
              <div className="panel-empty">
                <Scissors size={29} />
                <h3>
                  Your next great clip
                  <br />
                  is in here somewhere.
                </h3>
                <p>
                  {project.cues.length
                    ? "Let AI find the moments, or set your own in and out points."
                    : "Add a transcript to discover clips with AI, or create one manually."}
                </p>
                {!project.cues.length && (
                  <button
                    className="button secondary"
                    onClick={() => onTranscript()}
                  >
                    Add transcript
                  </button>
                )}
              </div>
            ) : (
              project.clips.map((clip, index) => (
                <button
                  key={clip.id}
                  aria-pressed={selectedId === clip.id}
                  className={`clip-card ${selectedId === clip.id ? "selected" : ""}`}
                  onClick={() => selectClip(clip)}
                >
                  <div className="clip-card-top">
                    <span>
                      CLIP {String(index + 1).padStart(2, "0")}
                      {clip.appearance ? " · CUSTOM" : ""}
                    </span>
                    {clip.score !== undefined && (
                      <span
                        className="clip-score"
                        title="AI editorial quality estimate; not a prediction of views"
                      >
                        <Sparkles size={11} />
                        {clip.score}
                      </span>
                    )}
                  </div>
                  <h3>{clip.title}</h3>
                  <div className="clip-time">
                    <Clock3 size={12} />
                    {formatTime(clip.start)} – {formatTime(clip.end)}
                    <span>{Math.round(outputDuration(clip))}s</span>
                  </div>
                  {clip.reason && <p>{clip.reason}</p>}
                </button>
              ))
            )}
          </div>
        </>
      ) : (
        <>
          <div className="transcript-toolbar">
            <span>{project.cues.length} segments</span>
            <button className="text-link" onClick={() => onTranscript()}>
              <Upload size={13} />
              {project.cues.length ? "Replace" : "Add transcript"}
            </button>
          </div>
          {transcriptError && (
            <p className="error-text" role="alert">
              {transcriptError}
            </p>
          )}
          {!!project.cues.length && (
            <button className="text-link reflow-button" onClick={onTranslate}>
              Translate captions
            </button>
          )}
          <div className="transcript-tools">
            <div className="search-box">
              <Search size={13} />
              <input
                aria-label="Search transcript"
                value={transcriptSearch}
                onChange={(e) => {
                  setTranscriptSearch(e.target.value);
                  goToPage(0);
                }}
                placeholder="Find words…"
              />
            </div>
            <button
              className="icon-button"
              aria-label="Add caption at playhead"
              onClick={() => {
                const start = Math.max(
                  0,
                  Math.min(time, project.duration - 0.1),
                );
                updateCues(
                  [
                    ...project.cues,
                    {
                      id: uid(),
                      start,
                      end: Math.min(start + 2, project.duration),
                      text: "New caption",
                    },
                  ].sort((a, b) => a.start - b.start),
                );
                setTranscriptSearch("");
              }}
            >
              <Plus size={16} />
            </button>
          </div>
          {project.cues.some((c) => c.text.trim().split(/\s+/).length > 12) && (
            <button
              className="reflow-button text-link"
              onClick={() =>
                updateCues(
                  reflowCues(project.cues).map((c) => ({
                    ...c,
                    id: uid(),
                  })),
                )
              }
            >
              Shorten long captions · estimated timing
            </button>
          )}
          {onCreateClip && project.cues.length > 0 && (
            <section
              className={selectionStyles.selection}
              aria-label="Transcript clip selection"
            >
              <div className={selectionStyles.selectionHeading}>
                <Scissors size={13} aria-hidden="true" />
                <span>Clip from transcript</span>
                {(selection.startId || selection.endId) && (
                  <button
                    aria-label="Clear transcript clip selection"
                    onClick={() => setSelection({ startId: null, endId: null })}
                  >
                    Clear
                  </button>
                )}
              </div>
              <p role="status">{selectionMessage}</p>
              {range && (
                <>
                  {transcriptSearch.trim() && (
                    <p>Includes every caption between the boundaries.</p>
                  )}
                  <div className={selectionStyles.selectionActions}>
                    <span>
                      {Number((range.end - range.start).toFixed(1))}s selected
                    </span>
                    <button
                      onClick={() => {
                        if (
                          onCreateClip(range.start, range.end, range.title) !==
                          false
                        )
                          setSelection({ startId: null, endId: null });
                      }}
                    >
                      Create clip
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
          <div className="transcript-list" ref={transcriptList}>
            {!project.cues.length ? (
              <div className="panel-empty">
                <FileText size={30} />
                <h3>Start with the words.</h3>
                <p>
                  Import captions, paste a transcript, or transcribe privately
                  on your device.
                </p>
                <button
                  className="button secondary"
                  onClick={() => onTranscript()}
                >
                  Add transcript
                </button>
              </div>
            ) : (
              visibleCues.map(({ cue, index }) => (
                <div
                  key={cue.id}
                  className={`cue ${time >= cue.start && time < cue.end ? "current" : ""} ${selectedCueIds.has(cue.id) ? selectionStyles.selectedCue : ""}`}
                >
                  <div className={selectionStyles.cueHeader}>
                    <button
                      className="cue-time"
                      onClick={() => seek(cue.start)}
                      aria-label={`Seek to ${formatTime(cue.start)}`}
                    >
                      {formatTime(cue.start, true)}
                    </button>
                    {cue.speaker !== undefined && (
                      <span
                        className="speaker-tag"
                        title={`Speaker ${cue.speaker + 1}`}
                      >
                        S{cue.speaker + 1}
                      </span>
                    )}
                    {onCreateClip && (
                      <div className={selectionStyles.boundaries}>
                        <button
                          aria-label={`Start clip at caption ${index + 1}`}
                          aria-pressed={startCue?.id === cue.id}
                          onClick={() => setBoundary("startId", cue.id)}
                        >
                          Start
                        </button>
                        <button
                          aria-label={`End clip at caption ${index + 1}`}
                          aria-pressed={endCue?.id === cue.id}
                          onClick={() => setBoundary("endId", cue.id)}
                        >
                          End
                        </button>
                      </div>
                    )}
                  </div>
                  <textarea
                    dir="auto"
                    aria-label={`Caption ${index + 1}`}
                    value={cue.text}
                    maxLength={PROJECT_LIMITS.captionCharacters}
                    rows={Math.min(
                      8,
                      Math.max(2, Math.ceil(cue.text.length / 32)),
                    )}
                    onChange={(e) =>
                      updateCues(
                        project.cues.map((c) =>
                          c.id === cue.id ? { ...c, text: e.target.value } : c,
                        ),
                      )
                    }
                  />
                  <div className="cue-controls">
                    <input
                      aria-label={`Caption ${index + 1} start seconds`}
                      type="number"
                      step="0.1"
                      min={0}
                      max={cue.end - 0.01}
                      value={Number(cue.start.toFixed(2))}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (n >= 0 && n < cue.end)
                          update({
                            cues: project.cues
                              .map((c) =>
                                c.id === cue.id ? { ...c, start: n } : c,
                              )
                              .sort((a, b) => a.start - b.start),
                          });
                      }}
                    />
                    <span>→</span>
                    <input
                      aria-label={`Caption ${index + 1} end seconds`}
                      type="number"
                      step="0.1"
                      min={cue.start + 0.01}
                      max={project.duration}
                      value={Number(cue.end.toFixed(2))}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (n > cue.start && n <= project.duration)
                          update({
                            cues: project.cues.map((c) =>
                              c.id === cue.id ? { ...c, end: n } : c,
                            ),
                          });
                      }}
                    />
                    <button
                      className="icon-button"
                      aria-label={`Split caption ${index + 1} at playhead`}
                      title="Split at the playhead; words are divided proportionally"
                      disabled={
                        time <= cue.start ||
                        time >= cue.end ||
                        cue.text.trim().split(/\s+/).length < 2
                      }
                      onClick={() => {
                        const parts = splitCue(cue, time);
                        if (parts) {
                          parts[1].id = uid();
                          updateCues(
                            project.cues.flatMap((c) =>
                              c.id === cue.id ? parts : [c],
                            ),
                          );
                        }
                      }}
                    >
                      <Scissors size={12} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={`Delete caption ${index + 1}`}
                      onClick={() =>
                        updateCues(project.cues.filter((c) => c.id !== cue.id))
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          {project.cues.length > 0 && (
            <div className="transcript-pagination">
              <span role="status">
                {matches.length
                  ? `${currentPage * 50 + 1}–${Math.min((currentPage + 1) * 50, matches.length)} of ${matches.length}`
                  : "No captions match your search"}
              </span>
              <div>
                <button
                  className="text-link"
                  disabled={currentCueIndex < 0}
                  onClick={() => {
                    goToPage(Math.floor(currentCueIndex / 50));
                    requestAnimationFrame(() =>
                      transcriptList.current
                        ?.querySelector(".cue.current")
                        ?.scrollIntoView({ block: "nearest" }),
                    );
                  }}
                >
                  At playhead
                </button>
                <button
                  className="icon-button"
                  aria-label="Previous caption page"
                  disabled={currentPage === 0}
                  onClick={() => goToPage(currentPage - 1)}
                >
                  ←
                </button>
                <button
                  className="icon-button"
                  aria-label="Next caption page"
                  disabled={currentPage + 1 >= pageCount}
                  onClick={() => goToPage(currentPage + 1)}
                >
                  →
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
