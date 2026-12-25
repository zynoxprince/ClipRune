"use client";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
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
  Smartphone,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { outputDuration, outputTimeAt } from "@/lib/cuts";
import { comparedWithUsual } from "@/lib/reframe";
import { sceneAt, scenesOf } from "@/lib/scenes";
import { LARGE_STEP } from "@/lib/shortcuts";
import { hasSounds } from "@/lib/sound-mix";
import { isOwn } from "@/lib/split-view";
import { formatTime } from "@/lib/transcript";
import {
  ASPECTS,
  isDrawn,
  sourceWord,
  type Aspect,
  type Clip,
  type Project,
  type VisualSettings,
} from "@/lib/types";
import { itsPicture, sendTo } from "@/lib/video-moves";
import { Preview, type TextPlacement } from "./preview";
import {
  PreviewHandles,
  type PictureDraft,
  type TextId,
  type WrittenTexts,
} from "./preview-handles";
import { viewChoices } from "./scene-controls";
import { useShortcutHint } from "./shortcut-keys";
import { PLAYBACK_SPEEDS, type Playback } from "./use-playback";
import type { SceneTools } from "./use-scenes";
import styles from "./preview-panel.module.css";

const SHAPES: { value: Aspect; label: string }[] = [
  { value: "9:16", label: "9:16 vertical" },
  { value: "4:5", label: "4:5 portrait" },
  { value: "1:1", label: "1:1 square" },
  { value: "16:9", label: "16:9 landscape" },
];

const VIEW_KEYS = ["show-both", "show-first", "show-second"] as const;

/** The finished picture, the hidden source it is drawn from, and playback. */
export function PreviewPanel({
  project,
  clip,
  playback,
  videoRef,
  screenRef,
  sourceUrl,
  mediaFrame,
  isCovered,
  onFrame,
  onError,
  written,
  onStyle,
  onCutaways,
  onText,
  scenes,
  onProblem,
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
  /** A dialog shows the same video in a picture of its own. */
  isCovered: boolean;
  /** The video has a newly decoded picture. */
  onFrame: () => void;
  onError: () => void;
  written: WrittenTexts;
  onStyle: (changes: Partial<VisualSettings>) => void;
  onCutaways: (broll: Project["broll"]) => void;
  /** Somebody clicked the captions or the title to change how they look. */
  onText: (text: TextId) => void;
  /** What is seen from now on. */
  scenes: Pick<SceneTools, "show" | "zoom" | "zoomAt">;
  onProblem: (message: string) => void;
  onFullScreen: () => void;
}) {
  const { time, speed } = playback;
  /** Whatever plays in a dialog has buttons of its own there. */
  const playing = playback.playing && !isCovered;
  const [safeZones, setSafeZones] = useState(false);
  const hint = useShortcutHint();
  const filmed = !!clip && !project.demo;
  const split = filmed && project.frameMode === "split";
  const scene = filmed ? sceneAt(scenesOf(project), time) : undefined;
  const closer = isOwn(scene) && comparedWithUsual(project, scene) === "closer";
  /** What the first one of two clicks was about. */
  const clicked = useRef({ time: 0, playing: false });
  // Dragging on the picture only touches the project once it is finished.
  const [draft, setDraft] = useState<PictureDraft | null>(null);
  const shown = useMemo(() => {
    const { texts, ...changes } = draft ?? {};
    return {
      project: draft ? { ...project, ...changes } : project,
      clip: clip && texts ? { ...clip, texts } : clip,
    };
  }, [project, clip, draft]);
  const [text, setText] = useState<TextPlacement>({});
  const placeHandles = useCallback(
    (next: TextPlacement) =>
      setText((current) => (samePlaces(current, next) ? current : next)),
    [],
  );
  return (
    <section className={`preview-panel ${styles.panel}`} aria-label="Preview">
      <div className={`${styles.top} ${split ? styles.switched : ""}`}>
        <select
          className={styles.shape}
          aria-label="Video shape"
          value={project.aspect}
          onChange={(event) =>
            onStyle({ aspect: event.target.value as Aspect })
          }
        >
          {SHAPES.map((shape) => (
            <option key={shape.value} value={shape.value}>
              {shape.label}
            </option>
          ))}
        </select>
        {project.aspect === "9:16" && (
          <button
            className={styles.toggle}
            aria-label="Safe zones"
            aria-pressed={safeZones}
            title="Show roughly where TikTok, Reels and Shorts put their buttons and text"
            onClick={() => setSafeZones(!safeZones)}
          >
            <Smartphone size={14} aria-hidden="true" />
            <span>Safe zones</span>
          </button>
        )}
        {filmed && (
          <div className={styles.now}>
            {split && (
              <div
                className={styles.views}
                role="group"
                aria-label="Views from the playhead on"
              >
                {viewChoices(project).map(({ value, label, only }, index) => (
                  <button
                    key={value}
                    aria-pressed={scene?.only === only}
                    title={hint(
                      only === undefined
                        ? "Show both views from here on"
                        : `Show only this view from here on`,
                      VIEW_KEYS[index],
                    )}
                    onClick={() => scenes.show(only)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <button
              className={styles.toggle}
              aria-label="Closer from the playhead on"
              aria-pressed={closer}
              title={hint(
                closer ? "Zoom out from here on" : "Zoom in from here on",
                "show-closer",
              )}
              onClick={scenes.zoom}
            >
              {closer ? (
                <ZoomOut size={15} aria-hidden="true" />
              ) : (
                <ZoomIn size={15} aria-hidden="true" />
              )}
              {!split && <span>Closer</span>}
            </button>
          </div>
        )}
      </div>
      <div ref={screenRef} className={styles.screen}>
        <div className={styles.stage}>
          <div
            className={styles.frame}
            style={{ "--ratio": ASPECTS[project.aspect] } as CSSProperties}
          >
            <Preview
              project={shown.project}
              clip={shown.clip}
              time={time}
              videoRef={videoRef}
              playing={playing}
              speed={speed}
              mediaFrame={mediaFrame}
              isCovered={isCovered}
              onText={placeHandles}
            />
            {project.demo && (
              <span className={styles.badge}>
                Animated sample
                {isSilent(project, clip) && <span> · no audio</span>}
              </span>
            )}
            {(sourceUrl || isDrawn(project)) && (
              <PreviewHandles
                project={shown.project}
                clip={shown.clip}
                time={time}
                playing={playing}
                text={text}
                written={written}
                safeZones={safeZones}
                onDraft={setDraft}
                onStyle={onStyle}
                onCutaways={onCutaways}
                onProblem={onProblem}
                onText={onText}
                onClick={(first) => {
                  if (first)
                    clicked.current = { time: playback.now(), playing };
                  playback.toggle();
                }}
                onDoubleClick={(at) => {
                  const { time, playing } = clicked.current;
                  // Two clicks play and pause again. Nobody wanted that here.
                  if (!playing) playback.seek(time);
                  scenes.zoomAt({ ...at, time });
                }}
              />
            )}
          </div>
        </div>
        <Transport
          project={project}
          clip={clip}
          playback={{ ...playback, playing }}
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
            if (videoRef.current) sendTo(videoRef.current, time);
            onFrame();
          }}
          onSeeked={async ({ currentTarget: video }) => {
            playback.arrive(video.currentTime);
            await itsPicture(video);
            onFrame();
          }}
          onEnded={playback.onEnded}
          onError={onError}
        />
      )}
    </section>
  );
}

/** The sample has no sound of its own, only what somebody adds to it. */
const isSilent = (project: Project, clip?: Clip) =>
  !!project.demo && !project.music && !hasSounds(project, clip);

const samePlaces = (a: TextPlacement, b: TextPlacement) =>
  JSON.stringify(a) === JSON.stringify(b);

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
          title={hint(
            clip ? "Repeat the clip" : `Repeat the ${sourceWord(project)}`,
            "loop",
          )}
          onClick={() => playback.setLoop(!loop)}
        >
          <Repeat size={15} />
        </button>
        <button
          className="icon-button"
          aria-label="Mute"
          aria-pressed={muted}
          title={hint(muted ? "Unmute" : "Mute", "mute")}
          disabled={isSilent(project, clip)}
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
