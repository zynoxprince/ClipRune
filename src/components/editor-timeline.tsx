"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, LoaderCircle } from "lucide-react";
import { audioSamples } from "@/lib/media";
import { buildWaveform, type Waveform } from "@/lib/waveform";
import { formatTime } from "@/lib/transcript";
import type { Clip, Project } from "@/lib/types";
export function EditorTimeline({
  project,
  selected,
  time,
  seek,
  media,
  onWaveform,
  onBusyChange,
  blocked = false,
}: {
  project: Project;
  selected?: Clip;
  time: number;
  seek: (time: number) => void;
  media?: Blob;
  onWaveform: (waveform: Waveform, source?: Blob) => void;
  onBusyChange?: (busy: boolean) => void;
  blocked?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);
  const working = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [media, project.id]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const captions = useMemo(
    () =>
      project.cues
        .map((c) => {
          const x = (c.start / project.duration) * 1000,
            w = ((c.end - c.start) / project.duration) * 1000;
          return `M${x.toFixed(2)} 37h${Math.max(0.6, w).toFixed(2)}v8h-${Math.max(0.6, w).toFixed(2)}z`;
        })
        .join(""),
    [project.cues, project.duration],
  );
  const waveform = useMemo(() => {
    if (!project.waveform) return "";
    const { peaks, duration } = project.waveform;
    const width = Math.min(1, duration / project.duration) * 1000;
    return peaks
      .map((p, i) => {
        const x = ((i + 0.5) / peaks.length) * width,
          h = p * 27;
        return `M${x.toFixed(2)} ${(17 - h / 2).toFixed(2)}v${Math.max(0.6, h).toFixed(2)}`;
      })
      .join("");
  }, [project.waveform, project.duration]);
  async function generate() {
    if (!media || working.current || blocked) return;
    if (media.size > 100 * 1024 * 1024 || project.duration > 1200) {
      setError(
        "Waveform decoding is limited to sources under 100 MB and 20 minutes. Captions and video editing remain available.",
      );
      return;
    }
    working.current = true;
    onBusyChange?.(true);
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    try {
      const samples = await audioSamples(media, {
        duration: project.duration,
        signal: abort.signal,
      });
      if (alive.current && !abort.signal.aborted)
        onWaveform(buildWaveform(samples), media);
    } catch {
      if (alive.current && !abort.signal.aborted)
        setError(
          "This browser could not decode an audio track. Try an MP4 with AAC audio.",
        );
    } finally {
      working.current = false;
      onBusyChange?.(false);
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className="timeline">
      <div className="timeline-ruler">
        <span>00:00</span>
        <span>{formatTime(project.duration / 2)}</span>
        <span>{formatTime(project.duration)}</span>
      </div>
      <div className="timeline-track">
        {selected && (
          <div
            className="timeline-selection"
            style={{
              left: `${(selected.start / project.duration) * 100}%`,
              width: `${((selected.end - selected.start) / project.duration) * 100}%`,
            }}
          />
        )}
        <svg
          className="audio-timeline"
          viewBox="0 0 1000 47"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {waveform && <path d={waveform} className="audio-peaks" />}
          <path d={captions} className="caption-regions" />
        </svg>
        <input
          type="range"
          aria-label="Video playhead"
          min={0}
          max={project.duration}
          step={0.05}
          value={Math.min(time, project.duration)}
          onChange={(e) => seek(Number(e.target.value))}
        />
        <div
          className="playhead"
          style={{ left: `${(time / project.duration) * 100}%` }}
        />
      </div>
      <div className="timeline-caption">
        <span>
          {selected
            ? `${formatTime(selected.end - selected.start)} selected`
            : "Full source"}{" "}
          · {waveform ? "audio + captions" : "caption timeline"}
        </span>
        <span>Space to play · ← → to seek</span>
      </div>
      {media && !project.waveform && (
        <button
          className="text-link waveform-button"
          disabled={busy || blocked}
          onClick={() => void generate()}
        >
          {busy ? (
            <LoaderCircle size={13} className="spin" />
          ) : (
            <AudioLines size={13} />
          )}{" "}
          {busy ? "Reading audio on this device…" : "Show audio waveform"}
        </button>
      )}
      {project.waveform && (
        <p className="waveform-note">Relative audio level · captions below</p>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
