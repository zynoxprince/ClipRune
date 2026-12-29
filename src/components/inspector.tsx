"use client";
import {
  AudioLines,
  Captions,
  Crop,
  Images,
  LayoutTemplate,
  MessageSquareText,
  Scissors,
  Type,
  WandSparkles,
} from "lucide-react";
import {
  hasOwnStyle,
  movementIn,
  ownSettings,
  type SettingsKind,
} from "@/lib/appearance";
import type { Style } from "@/lib/style-templates";
import {
  isDrawn,
  type CaptionLanguage,
  type Clip,
  type ClipWords,
  type Project,
  type VisualSettings,
} from "@/lib/types";
import type { LanguageName } from "@/lib/languages";
import { BrollPanel } from "./broll-panel";
import { CaptionControls, type EmphasisControls } from "./caption-controls";
import { CoverMaker } from "./cover-maker";
import { EffectsPanel } from "./effects-panel";
import {
  FaceFramingTools,
  type FaceFramingControls,
} from "./face-framing-tools";
import type { FrameSource } from "./frame-thumb";
import { FramingControls } from "./framing-controls";
import { PostPanel } from "./post-panel";
import type { Settings } from "./settings";
import { SoundPanel, type SoundTools } from "./sound-panel";
import { TemplatesPanel } from "./templates-panel";
import { TextPanel } from "./text-panel";
import { TightenPanel, type ListeningControls } from "./tighten-panel";
import type { BrollTools } from "./use-broll";
import type { PostTools } from "./use-posts";
import type { SceneTools } from "./use-scenes";
import type { DirectorControls } from "./view-director";
import type { StyleTools } from "./use-styles";
import type { TextTools } from "./use-texts";
import styles from "./inspector.module.css";

export const INSPECTOR_TABS = [
  { id: "templates", label: "Templates", Icon: LayoutTemplate },
  { id: "captions", label: "Captions", Icon: Captions },
  { id: "text", label: "Text", Icon: Type },
  { id: "frame", label: "Layout", Icon: Crop },
  { id: "effects", label: "Effects", Icon: WandSparkles },
  { id: "sound", label: "Sound", Icon: AudioLines },
  { id: "tighten", label: "Tighten", Icon: Scissors },
  { id: "broll", label: "B-roll", Icon: Images },
  { id: "post", label: "Post", Icon: MessageSquareText },
] as const;
export type InspectorTab = (typeof INSPECTOR_TABS)[number]["id"];
/** Tools whose settings apply to all clips or to one. */
const STYLING: ReadonlySet<InspectorTab> = new Set([
  "templates",
  "captions",
  "frame",
  "effects",
  "sound",
]);
export type StyleScope = "all" | "clip";

export function Inspector({
  tab,
  onTab,
  project,
  styled,
  clip,
  scope,
  onScope,
  source,
  settings,
  emphasis,
  faceFraming,
  listening,
  sound,
  texts,
  onShowText,
  pictures,
  posts,
  notify,
  seek,
  onPlayFrom,
  update,
  updateStyle,
  updateFocus,
  onSwapViews,
  scenes,
  director,
  updateClip,
  onWrite,
  styles: saved,
  onStyle,
  onSaveStyle,
  onLikeAll,
  onStyleToAll,
  onSpeedToAll,
  onTranscribe,
  onSpeakers,
  onTranslate,
}: {
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  project: Project;
  /** The project with the selected clip's own settings applied. */
  styled: Project;
  clip?: Clip;
  scope: StyleScope;
  onScope: (scope: StyleScope) => void;
  source: FrameSource;
  settings: Settings;
  emphasis: EmphasisControls;
  faceFraming: FaceFramingControls;
  listening: ListeningControls;
  sound: SoundTools;
  texts: TextTools;
  /** Opens a text and goes to where it is seen. */
  onShowText: (id: string) => void;
  pictures: BrollTools;
  posts: PostTools;
  notify: (message: string, undoLabel?: string) => void;
  seek: (time: number) => void;
  onPlayFrom: (time: number) => void;
  update: (changes: Partial<Project>) => boolean;
  /** Follows the "All clips / This clip" choice. */
  updateStyle: (changes: Partial<VisualSettings>) => void;
  /** The same, but clips with focus points of their own are left alone. */
  updateFocus: (changes: Partial<VisualSettings>) => void;
  onSwapViews: () => void;
  /** Which views of a split screen are seen when. */
  scenes: SceneTools;
  director: DirectorControls;
  updateClip: (changes: Partial<Clip>) => void;
  /** Writes on the clip or its post, in one of its languages. */
  onWrite: (words: ClipWords, language?: CaptionLanguage) => void;
  /** Styles of one's own, and what new projects start with. */
  styles: StyleTools;
  onStyle: (style: Style) => void;
  /** Asks for a name for the current style. */
  onSaveStyle: () => void;
  /** Gives this clip what all others have. */
  onLikeAll: (kind: SettingsKind) => void;
  /** Gives every clip what this one has decided for itself. */
  onStyleToAll: (kind: SettingsKind) => void;
  onSpeedToAll: () => void;
  onTranscribe: () => void;
  /** Goes to the names and colors of those who talk. */
  onSpeakers: () => void;
  /** Adds a language to all that is written, or what is missing of it. */
  onTranslate: (language?: LanguageName) => void;
}) {
  const styling = STYLING.has(tab);
  const layout = scope === "clip" && clip ? styled : project;
  const moving = movementIn(styled);
  const aimed = !!clip?.appearance?.[moving];
  const kind = tab === "sound" ? "sound" : "picture";
  const place = { time: source.time, playing: source.playing, seek };
  const own = ownSettings(clip, kind, project);
  // With a single clip, there is nothing to tell apart.
  const hasScope =
    project.clips.length > 1 || scope === "clip" || hasOwnStyle(own);
  const scopePicker = hasScope && (
    <ScopePicker {...{ clip, kind, scope, onScope }} />
  );
  const ownStyle = hasScope && own && (
    <div className={styles.own}>
      <button className="text-link" onClick={() => onLikeAll(kind)}>
        {kind === "sound"
          ? "Use the project's sound for this clip"
          : "Use project defaults for this clip"}
      </button>
      {hasOwnStyle(own) && (
        <button className="text-link" onClick={() => onStyleToAll(kind)}>
          Copy its {kind === "sound" ? "sound" : "style"} to all clips
        </button>
      )}
    </div>
  );
  return (
    <section className={`inspector ${styles.inspector}`}>
      <div className={styles.rail} role="group" aria-label="Clip tools">
        {INSPECTOR_TABS.map(({ id, label, Icon }) => (
          <button key={id} aria-pressed={tab === id} onClick={() => onTab(id)}>
            <Icon size={18} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {/* Every tool starts at its top. */}
      <div key={tab} className={`inspector-body ${styles.body}`}>
        <header className={styles.head}>
          <h2>{INSPECTOR_TABS.find(({ id }) => id === tab)!.label}</h2>
          {styling && scopePicker}
        </header>
        {styling && ownStyle}
        {tab === "tighten" && (
          <TightenPanel
            project={project}
            clip={clip}
            place={place}
            bleeps={sound.bleeps}
            listening={listening}
            onPlayFrom={onPlayFrom}
            onChange={updateClip}
            onSpeedToAll={onSpeedToAll}
            onFindBleeps={sound.onFindBleeps}
            onTranscribe={onTranscribe}
          />
        )}
        {tab === "broll" && (
          <BrollPanel
            project={project}
            clip={clip}
            time={source.time}
            tools={pictures}
            problems={sound.problems}
            settings={settings}
            update={update}
            seek={seek}
            notify={notify}
          />
        )}
        {tab === "post" && (
          <PostPanel
            project={project}
            clip={clip}
            tools={posts}
            onWrite={onWrite}
            onTranscribe={onTranscribe}
            onTranslate={onTranslate}
          />
        )}
        {tab === "post" && clip && (
          <CoverMaker
            project={styled}
            clip={clip}
            source={source}
            available={listening.available || isDrawn(project)}
            notify={notify}
          />
        )}
        {tab === "text" && (
          <TextPanel
            project={styled}
            clip={clip}
            time={source.time}
            tools={texts}
            update={updateStyle}
            onWrite={onWrite}
            onShow={onShowText}
            onTranslate={onTranslate}
            notify={notify}
            scope={
              hasScope && (
                <div className={styles.titleScope}>
                  <span className="field-label">Its look is for</span>
                  {scopePicker}
                  {ownStyle}
                </div>
              )
            }
          />
        )}
        {tab === "templates" && (
          <TemplatesPanel
            project={styled}
            clip={clip}
            source={source}
            tools={saved}
            onApply={onStyle}
          />
        )}
        {tab === "captions" && (
          <CaptionControls
            project={styled}
            update={updateStyle}
            onSaveStyle={onSaveStyle}
            onSpeakers={onSpeakers}
            onTranslate={onTranslate}
            emphasis={emphasis}
          />
        )}
        {tab === "effects" && (
          <EffectsPanel
            project={styled}
            clip={clip}
            source={source}
            listening={listening}
            update={updateStyle}
          />
        )}
        {tab === "sound" && (
          <SoundPanel
            project={styled}
            clip={clip}
            tools={sound}
            listening={listening}
            place={place}
            update={updateStyle}
            onPlayFrom={onPlayFrom}
            onTranscribe={onTranscribe}
          />
        )}
        {tab === "frame" && (
          <FramingControls
            project={layout}
            update={updateStyle}
            onArtwork={update}
            focus={{
              project: scope === "clip" || aimed ? styled : project,
              update: updateFocus,
              note: focusNote(project, clip, scope, moving),
            }}
            onSwapViews={onSwapViews}
            scenes={
              clip && !styled.demo
                ? { project: styled, clip, tools: scenes, director }
                : undefined
            }
            time={source.time}
            playing={source.playing}
            seek={seek}
          >
            <FaceFramingTools
              {...faceFraming}
              split={
                layout.frameMode === "split" &&
                (layout.cameraAt === undefined ? "people" : "screen")
              }
            />
          </FramingControls>
        )}
      </div>
    </section>
  );
}

/** Focus points belong to one clip more often than other settings do. */
function focusNote(
  project: Project,
  clip: Clip | undefined,
  scope: StyleScope,
  moving: ReturnType<typeof movementIn>,
) {
  if (scope === "clip" || project.clips.length < 2) return;
  if (clip?.appearance?.[moving]) return "Changes here are for this clip only.";
  const others = project.clips.filter(
    ({ appearance }) => appearance?.[moving]?.length,
  ).length;
  if (others === 1)
    return "One clip has focus points of its own and stays as it is.";
  if (others)
    return `${others} clips have focus points of their own and stay as they are.`;
}

/** Whether a change is for every clip, or only for the selected one. */
function ScopePicker({
  clip,
  kind,
  scope,
  onScope,
}: {
  clip?: Clip;
  kind: SettingsKind;
  scope: StyleScope;
  onScope: (scope: StyleScope) => void;
}) {
  const everyClip = !clip || scope === "all";
  return (
    <div
      className={`segmented ${styles.scope}`}
      role="group"
      aria-label={`Apply ${kind === "sound" ? "sound" : "style"} changes to`}
    >
      <button
        className={everyClip ? "active" : ""}
        aria-pressed={everyClip}
        title="Changes apply to every clip"
        onClick={() => onScope("all")}
      >
        All clips
      </button>
      <button
        disabled={!clip}
        className={everyClip ? "" : "active"}
        aria-pressed={!everyClip}
        title="Changes affect this clip only"
        onClick={() => onScope("clip")}
      >
        This clip
      </button>
    </div>
  );
}
