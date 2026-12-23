"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LoaderCircle, Pause, Play } from "lucide-react";
import { projectForClip } from "@/lib/appearance";
import { cutAt } from "@/lib/cuts";
import type { FaceFramingProgress } from "@/lib/face-framing-job";
import {
  describeFraming,
  describeSearch,
  type Framing,
} from "@/lib/follow-faces";
import { formatTime } from "@/lib/transcript";
import type { Clip, Project } from "@/lib/types";
import {
  goesFurther,
  goStraight,
  itsPicture,
  moveTo,
  sendTo,
} from "@/lib/video-moves";
import { Dialog } from "./dialog";
import { Preview } from "./preview";
import styles from "./face-framing-dialog.module.css";

/** Shows a suggested framing next to the one that a clip has now. */
export function FaceFramingDialog({
  project,
  clip,
  sourceBlob,
  progress,
  plan,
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
  plan?: Framing;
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
  const points = plan?.points.length ? plan.points : undefined;
  const changes = suggested && points ? plan?.changes : undefined;
  const showingSuggestion = !!changes;
  const styled = useMemo(() => projectForClip(project, clip), [project, clip]);
  const split = styled.frameMode === "split";
  /** Next to a screen, only one view belongs to people. */
  const shared = split && styled.cameraAt === undefined;
  const previewProject = useMemo(
    () => ({ ...styled, ...changes }),
    [styled, changes],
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
        sendTo(video, clip.end);
        setTime(clip.end);
        return;
      }
      const cut = cutAt(clip, video.currentTime);
      if (cut && !video.seeking) sendTo(video, cut.end);
      if (now - lastUpdate >= 100) {
        setTime(Math.max(clip.start, video.currentTime));
        lastUpdate = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, clip]);

  function snapshotTime(video: HTMLVideoElement) {
    if (Number.isFinite(video.currentTime) && !goesFurther(video))
      setTime(Math.max(clip.start, Math.min(clip.end, video.currentTime)));
  }

  function seek(next: number) {
    const video = videoRef.current;
    if (!video || !ready || !Number.isFinite(next)) return;
    const bounded = Math.max(clip.start, Math.min(clip.end, next));
    if (bounded === clip.end) video.pause();
    moveTo(video, bounded);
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
    goStraight(video);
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

  const looking = progress.stage === "looking" && progress.total > 0;
  return (
    <Dialog
      title="Suggest face framing"
      onClose={() => pauseThen(onClose)}
      wide
    >
      <p className={styles.scope}>
        For <strong>{clip.title}</strong> · {formatTime(clip.start, true)}–
        {formatTime(clip.end, true)} in the source video. Apply replaces this
        clip’s {split ? "aims for both views" : "manual focus points"}.
      </p>
      {!plan && (
        <p className={styles.explanation}>
          {shared
            ? "Each view stays with one person. Whoever is there alone has all of the frame."
            : "The crop stays with the people in the picture. If not everybody fits, it turns to whoever talks, just before they begin. Who that is can only be guessed from moving mouths, so have a look before you apply it."}
        </p>
      )}

      {busy && (
        <div className={styles.progress}>
          <div className={styles.progressHeading} role="status">
            <LoaderCircle size={18} className="spin" aria-hidden="true" />
            <span>{describeSearch({ what: "faces", progress })}</span>
          </div>
          <progress
            aria-label="Face analysis progress"
            max={Math.max(1, progress.total)}
            value={looking ? progress.done : undefined}
          />
          <p>Closing this dialog cancels the analysis.</p>
        </div>
      )}

      {plan && !busy && (
        <section className={styles.results} aria-label="Analysis results">
          <p className={styles.resultTitle} role="status">
            {points
              ? `${points.length} suggested focus points ready to review.`
              : "No faces detected. Your focus points are unchanged."}
          </p>
          {points ? (
            <ul className={styles.notes} aria-label="Framing review notes">
              {describeFraming(plan, shared).map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.advice}>
              Faces that are small, covered or turned away can be missed. Drag
              the picture in the editor to aim the crop by hand.
            </p>
          )}
        </section>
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
              disabled={!points}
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
            sendTo(event.currentTarget, clip.start);
            setTime(clip.start);
          }}
          onLoadedData={() => {
            setReady(true);
            setMediaFrame((value) => value + 1);
          }}
          onSeeked={async ({ currentTarget: video }) => {
            snapshotTime(video);
            await itsPicture(video);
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
              sendTo(video, clip.end);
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

      <p className={styles.localNote}>
        Runs on your device. First use downloads about 16 MB of model and engine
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
        {!busy && error && (
          <button
            type="button"
            className="button secondary"
            onClick={() => pauseThen(onRetry)}
          >
            Try again
          </button>
        )}
        <button
          type="button"
          className="button primary"
          disabled={busy || !points || !ready || Boolean(error || previewError)}
          onClick={() => pauseThen(onApply)}
        >
          Apply to this clip
        </button>
      </div>
    </Dialog>
  );
}
