"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LoaderCircle, Pause, Play } from "lucide-react";
import type {
  FaceFramingProgress,
  FaceFramingResult,
} from "@/lib/face-framing-protocol";
import { formatTime } from "@/lib/transcript";
import type { Clip, Project } from "@/lib/types";
import { Dialog } from "./dialog";
import { Preview } from "./preview";
import styles from "./face-framing-dialog.module.css";

const stageLabels: Record<FaceFramingProgress["stage"], string> = {
  preflight: "Checking the selected clip…",
  loading: "Loading the face model on your device…",
  analyzing: "Looking for faces in the selected clip…",
};

export function FaceFramingDialog({
  project,
  clip,
  sourceBlob,
  progress,
  result,
  error,
  busy,
  onClose,
  onApply,
  onRetry,
}: {
  project: Project;
  clip: Clip;
  sourceBlob: Blob;
  progress: FaceFramingProgress;
  result?: FaceFramingResult;
  error?: string;
  busy: boolean;
  onClose: () => void;
  onApply: () => void;
  onRetry: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrubId = useId();
  const [time, setTime] = useState(clip.start);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [mediaFrame, setMediaFrame] = useState(0);
  const [previewError, setPreviewError] = useState("");
  const [suggested, setSuggested] = useState(true);
  const proposal = result?.status === "proposal" ? result : undefined;
  const showingSuggestion = Boolean(proposal && suggested);
  const previewProject = useMemo(
    () =>
      showingSuggestion && proposal
        ? { ...project, cropKeyframes: proposal.points }
        : project,
    [project, proposal, showingSuggestion],
  );

  // A separate media element and owned URL keep scrubbing independent of the
  // editor and survive the editor releasing its source URL. StrictMode cleanup
  // releases each setup's URL before the next setup creates another one.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const url = URL.createObjectURL(sourceBlob);
    video.src = url;
    video.load();
    return () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
  }, [sourceBlob]);

  useEffect(() => {
    if (!playing) return;
    const video = videoRef.current;
    if (!video) return;
    let frame = 0;
    let lastUpdate = 0;
    const tick = (now: number) => {
      if (video.currentTime >= clip.end) {
        video.pause();
        video.currentTime = clip.end;
        setTime(clip.end);
        return;
      }
      if (now - lastUpdate >= 100) {
        setTime(Math.max(clip.start, video.currentTime));
        lastUpdate = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, clip.start, clip.end]);

  function snapshotTime(video: HTMLVideoElement) {
    if (Number.isFinite(video.currentTime))
      setTime(Math.max(clip.start, Math.min(clip.end, video.currentTime)));
  }

  function seek(next: number) {
    const video = videoRef.current;
    if (!video || !ready || !Number.isFinite(next)) return;
    const bounded = Math.max(clip.start, Math.min(clip.end, next));
    if (bounded === clip.end) video.pause();
    video.currentTime = bounded;
    setTime(bounded);
  }

  function togglePlayback() {
    const video = videoRef.current;
    if (!video || !ready) return;
    if (!video.paused) {
      video.pause();
      snapshotTime(video);
      return;
    }
    if (video.currentTime >= clip.end || video.currentTime < clip.start)
      seek(clip.start);
    setPreviewError("");
    const source = video.src;
    void video.play().catch((reason: unknown) => {
      if (reason instanceof DOMException && reason.name === "AbortError")
        return;
      if (videoRef.current === video && video.src === source)
        setPreviewError(
          "Preview playback did not start. Press Play to try again.",
        );
    });
  }

  function pauseThen(action: () => void) {
    videoRef.current?.pause();
    action();
  }

  const analyzed = Math.max(0, Math.min(progress.total, progress.completed));
  return (
    <Dialog
      title="Suggest face framing"
      onClose={() => pauseThen(onClose)}
      wide
    >
      <p className={styles.scope}>
        For <strong>{clip.title}</strong> · {formatTime(clip.start, true)}–
        {formatTime(clip.end, true)} in the source video. Apply replaces this
        clip’s manual focus points.
      </p>
      <p className={styles.explanation}>
        Suggestions follow nearby detected faces. When the transcript labels
        several speakers, the crop cuts to the face whose mouth moves while each
        voice talks. Otherwise it does not know who is speaking. Review the crop
        before applying.
      </p>

      {busy && (
        <div className={styles.progress}>
          <div className={styles.progressHeading} role="status">
            <LoaderCircle size={18} className="spin" aria-hidden="true" />
            <span>
              {stageLabels[progress.stage]}
              {progress.stage === "analyzing" && progress.total > 0 && (
                <>
                  {" "}
                  {analyzed} / {progress.total} frames sampled.
                </>
              )}
            </span>
          </div>
          <progress
            aria-label="Face analysis progress"
            max={Math.max(1, progress.total)}
            value={
              progress.stage === "analyzing" && progress.total > 0
                ? analyzed
                : undefined
            }
          />
          <p>Closing this dialog cancels the analysis.</p>
        </div>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <section className={styles.preview} aria-label="Framing preview">
        <div className={styles.previewHeading}>
          <strong>
            {showingSuggestion ? "Suggested framing" : "Original framing"}
          </strong>
          <div
            className={styles.toggle}
            role="group"
            aria-label="Preview framing"
          >
            <button
              type="button"
              aria-pressed={!showingSuggestion}
              onClick={() => setSuggested(false)}
            >
              Original
            </button>
            <button
              type="button"
              aria-pressed={showingSuggestion}
              disabled={!proposal}
              onClick={() => setSuggested(true)}
            >
              Suggested
            </button>
          </div>
        </div>
        <div className={styles.stage}>
          <Preview
            project={previewProject}
            clip={clip}
            time={time}
            videoRef={videoRef}
            playing={playing}
            mediaFrame={mediaFrame}
          />
        </div>
        <video
          ref={videoRef}
          hidden
          playsInline
          preload="auto"
          onLoadStart={() => {
            setReady(false);
            setPlaying(false);
            setPreviewError("");
          }}
          onLoadedMetadata={(event) => {
            event.currentTarget.currentTime = clip.start;
            setTime(clip.start);
          }}
          onLoadedData={() => {
            setReady(true);
            setMediaFrame((value) => value + 1);
          }}
          onSeeked={(event) => {
            snapshotTime(event.currentTarget);
            setMediaFrame((value) => value + 1);
          }}
          onPlay={() => setPlaying(true)}
          onPause={(event) => {
            setPlaying(false);
            snapshotTime(event.currentTarget);
          }}
          onTimeUpdate={(event) => {
            const video = event.currentTarget;
            if (video.currentTime >= clip.end && !video.paused) {
              video.pause();
              video.currentTime = clip.end;
            }
            snapshotTime(video);
          }}
          onError={() => {
            setReady(false);
            setPlaying(false);
            setPreviewError(
              "Could not preview this video. Try reopening the dialog.",
            );
          }}
        />
        <div className={styles.playback}>
          <button
            type="button"
            className="button secondary"
            aria-label={playing ? "Pause preview" : "Play preview"}
            disabled={!ready}
            onClick={togglePlayback}
          >
            {playing ? (
              <Pause size={16} aria-hidden="true" />
            ) : (
              <Play size={16} aria-hidden="true" />
            )}
            {playing ? "Pause" : "Play"}
          </button>
          <div className={styles.scrub}>
            <label htmlFor={scrubId}>Preview position in source video</label>
            <input
              id={scrubId}
              type="range"
              min={clip.start}
              max={clip.end}
              step={0.01}
              value={time}
              aria-valuetext={`${formatTime(time, true)} in the source video`}
              disabled={!ready}
              onChange={(event) => seek(Number(event.target.value))}
            />
            <span className={styles.time}>
              {formatTime(time, true)} / {formatTime(clip.end, true)}
            </span>
          </div>
        </div>
        {previewError && (
          <p className={styles.error} role="alert">
            {previewError}
          </p>
        )}
      </section>

      {result && !busy && (
        <section className={styles.results} aria-label="Analysis results">
          <p className={styles.resultTitle} role="status">
            {result.status === "proposal"
              ? `${result.points.length} suggested focus points ready to review.`
              : "No faces detected. Your focus points are unchanged."}
          </p>
          <dl className={styles.stats}>
            <div>
              <dt>Frames sampled</dt>
              <dd>{result.sampledFrames}</dd>
            </div>
            <div>
              <dt>With a face</dt>
              <dd>{result.detectedFrames}</dd>
            </div>
            <div>
              <dt>Multiple faces</dt>
              <dd>{result.multipleFaceFrames}</dd>
            </div>
            <div>
              <dt>No face detected</dt>
              <dd>{result.missingFaceFrames}</dd>
            </div>
            {result.missingDecodedFrames > 0 && (
              <div>
                <dt>Frames unavailable</dt>
                <dd>{result.missingDecodedFrames}</dd>
              </div>
            )}
          </dl>
          {result.warnings.length > 0 && (
            <ul className={styles.warnings} aria-label="Framing review notes">
              {result.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p className={styles.localNote}>
        Runs on your device. First use downloads about 12 MB of model and engine
        files. Your video stays on this device.
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className="button secondary"
          onClick={() => pauseThen(onClose)}
        >
          {busy ? "Cancel analysis" : "Discard"}
        </button>
        {!busy && (error || result) && (
          <button
            type="button"
            className="button secondary"
            onClick={() => pauseThen(onRetry)}
          >
            {error ? "Try again" : "Analyze again"}
          </button>
        )}
        <button
          type="button"
          className="button primary"
          disabled={
            busy || !proposal || !ready || Boolean(error || previewError)
          }
          onClick={() => pauseThen(onApply)}
        >
          Apply to this clip
        </button>
      </div>
    </Dialog>
  );
}
