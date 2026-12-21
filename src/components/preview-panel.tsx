"use client";
import {
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  Maximize,
  Minimize,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { outputDuration, outputTimeAt } from "@/lib/cuts";
import { LARGE_STEP } from "@/lib/shortcuts";
import { formatTime } from "@/lib/transcript";
import { ASPECTS, type Aspect, type Clip, type Project } from "@/lib/types";
import { Preview } from "./preview";
import { useShortcutHint } from "./shortcut-keys";
import { PLAYBACK_SPEEDS, type Playback } from "./use-playback";
import styles from "./preview-panel.module.css";

const SHAPES: { value: Aspect; label: string }[] = [
  { value: "9:16", label: "9:16 vertical" },
  { value: "4:5", label: "4:5 portrait" },
  { value: "1:1", label: "1:1 square" },
  { value: "16:9", label: "16:9 landscape" },
];

/** The finished picture, the hidden source it is drawn from, and playback. */
export function PreviewPanel({
  project,
  clip,
  playback,
  videoRef,
  screenRef,
  sourceUrl,
  mediaFrame,
  onFrame,
  onError,
  onAspect,
  onFullScreen,
}: {
  /** The project as this clip will be exported, with its own style applied. */
  project: Project;
  clip?: Clip;
  playback: Playback;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** What fills the display in full-screen mode. */
  screenRef: RefObject<HTMLDivElement | null>;
  sourceUrl?: string;
  mediaFrame: number;
  /** The video has a newly decoded picture. */
  onFrame: () => void;
  onError: () => void;
  onAspect: (aspect: Aspect) => void;
  onFullScreen: () => void;
}) {
  const { time, playing, speed } = playback;
  return (
    <section className={`preview-panel ${styles.panel}`} aria-label="Preview">
      <div className={styles.top}>
        <select
          className={styles.shape}
          aria-label="Video shape"
          value={project.aspect}
          onChange={(event) => onAspect(event.target.value as Aspect)}
        >
          {SHAPES.map((shape) => (
            <option key={shape.value} value={shape.value}>
              {shape.label}
            </option>
          ))}
        </select>
      </div>
      <div ref={screenRef} className={styles.screen}>
        <div className={styles.stage}>
          <div
            className={styles.frame}
            style={{ "--ratio": ASPECTS[project.aspect] } as CSSProperties}
          >
            <Preview
              project={project}
              clip={clip}
              time={time}
              videoRef={videoRef}
              playing={playing}
              speed={speed}
              mediaFrame={mediaFrame}
            />
            {project.demo && (
              <span className={styles.badge}>Animated sample · no audio</span>
            )}
          </div>
        </div>
        <Transport
          project={project}
          clip={clip}
          playback={playback}
          disabled={!sourceUrl && !project.demo}
          onFullScreen={onFullScreen}
        />
      </div>
      {sourceUrl && (
        <video
          ref={videoRef}
          src={sourceUrl}
          className="source-video"
          playsInline
          muted={playback.muted}
          preload="auto"
          onLoadedData={() => {
            if (videoRef.current) videoRef.current.currentTime = time;
            onFrame();
          }}
          onSeeked={() => {
            playback.show(videoRef.current?.currentTime ?? 0);
            onFrame();
          }}
          onEnded={playback.onEnded}
          onError={onError}
        />
      )}
    </section>
  );
}

function Transport({
  project,
  clip,
  playback,
  disabled,
  onFullScreen,
}: {
  project: Project;
  clip?: Clip;
  playback: Playback;
  disabled: boolean;
  onFullScreen: () => void;
}) {
  const { time, playing, speed, loop, muted, now, seek } = playback;
  const hint = useShortcutHint();
  const full = useFullScreen();
  const inside = clip && time >= clip.start && time <= clip.end;
  return (
    <div className={styles.transport}>
      <p className={styles.clock}>
        {/* A tightened clip runs shorter than its place in the source. */}
        {inside ? (
          <>
            {formatTime(outputTimeAt(clip, time), true)}
            <small> / {formatTime(outputDuration(clip), true)} clip</small>
          </>
        ) : (
          <>
            {formatTime(time, true)}
            <small> / {formatTime(project.duration, true)}</small>
          </>
        )}
      </p>
      <div className={styles.buttons}>
        <button
          className="icon-button"
          aria-label="Go to clip start"
          title={hint("Go to clip start", "clip-start")}
          disabled={disabled}
          onClick={() => seek(clip?.start ?? 0)}
        >
          <SkipBack size={16} />
        </button>
        <button
          className="icon-button"
          aria-label="Back 5 seconds"
          title={hint("Back 5 seconds", "back-far")}
          disabled={disabled}
          onClick={() => seek(now() - LARGE_STEP)}
        >
          <RotateCcw size={16} />
        </button>
        <button
          className={styles.play}
          aria-label={playing ? "Pause" : "Play"}
          disabled={disabled}
          onClick={playback.toggle}
        >
          {playing ? (
            <Pause size={18} fill="currentColor" />
          ) : (
            <Play size={18} fill="currentColor" />
          )}
        </button>
        <button
          className="icon-button"
          aria-label="Forward 5 seconds"
          title={hint("Forward 5 seconds", "forward-far")}
          disabled={disabled}
          onClick={() => seek(now() + LARGE_STEP)}
        >
          <RotateCw size={16} />
        </button>
        <button
          className="icon-button"
          aria-label="Go to clip end"
          title={hint("Go to clip end", "clip-end")}
          disabled={disabled}
          onClick={() => seek(clip?.end ?? project.duration)}
        >
          <SkipForward size={16} />
        </button>
      </div>
      <div className={styles.options}>
        <select
          className={styles.speed}
          aria-label="Playback speed"
          value={speed}
          onChange={(event) => playback.setSpeed(Number(event.target.value))}
        >
          {PLAYBACK_SPEEDS.map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </select>
        <button
          className="icon-button"
          aria-label="Repeat"
          aria-pressed={loop}
          title={hint(clip ? "Repeat the clip" : "Repeat the video", "loop")}
          onClick={() => playback.setLoop(!loop)}
        >
          <Repeat size={15} />
        </button>
        <button
          className="icon-button"
          aria-label="Mute"
          aria-pressed={muted}
          title={hint(muted ? "Unmute" : "Mute", "mute")}
          disabled={project.demo}
          onClick={() => playback.setMuted(!muted)}
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
        {full.supported && (
          <button
            className="icon-button"
            aria-label={full.active ? "Exit full screen" : "Full screen"}
            title={hint("Full screen", "fullscreen")}
            onClick={onFullScreen}
          >
            {full.active ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>
        )}
      </div>
    </div>
  );
}

const watchFullScreen = (notify: () => void) => {
  document.addEventListener("fullscreenchange", notify);
  return () => document.removeEventListener("fullscreenchange", notify);
};
/** Phones often allow full screen for plain video elements only. */
function useFullScreen() {
  const active = useSyncExternalStore(
    watchFullScreen,
    () => !!document.fullscreenElement,
    () => false,
  );
  const supported = useSyncExternalStore(
    watchFullScreen,
    () => document.fullscreenEnabled === true,
    () => false,
  );
  return { active, supported };
}
