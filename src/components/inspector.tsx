"use client";
import {
  AudioLines,
  Captions,
  Crop,
  Images,
  LayoutTemplate,
  MessageSquareText,
  Scissors,
  Trash2,
  Type,
  WandSparkles,
} from "lucide-react";
import {
  hasOwnStyle,
  movementIn,
  ownSettings,
  withoutOwnSettings,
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
  onStyleToAll,
  onSpeedToAll,
  onDeleteClip,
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
  /** Gives every clip what this one has decided for itself. */
  onStyleToAll: (kind: SettingsKind) => void;
  onSpeedToAll: () => void;
  onDeleteClip: () => void;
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
  const scopePicker = (
    <ScopePicker
      clip={clip}
      kind={kind}
      scope={scope}
      onScope={onScope}
      onReset={() => updateClip({ appearance: withoutOwnSettings(clip, kind) })}
      onStyleToAll={() => onStyleToAll(kind)}
    />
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
            scope={scopePicker}
          />
        )}
        {styling && scopePicker}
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
        {styling && clip && (
          <ClipDetails
            clip={clip}
            updateClip={updateClip}
            onDelete={onDeleteClip}
          />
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
  if (scope === "clip") return;
  if (clip?.appearance?.[moving])
    return "This clip has a focus of its own. Changes here are for this clip only.";
  const others = project.clips.filter(
    ({ appearance }) => appearance?.[moving]?.length,
  ).length;
  if (others === 1)
    return "One clip has focus points of its own and stays as it is.";
  if (others)
    return `${others} clips have focus points of their own and stay as they are.`;
}

function ScopePicker({
  clip,
  kind,
  scope,
  onScope,
  onReset,
  onStyleToAll,
}: {
  clip?: Clip;
  kind: SettingsKind;
  scope: StyleScope;
  onScope: (scope: StyleScope) => void;
  onReset: () => void;
  onStyleToAll: () => void;
}) {
  const everyClip = !clip || scope === "all";
  const own = ownSettings(clip, kind);
  return (
    <div className="style-scope">
      <span className="field-label">
        Apply {kind === "sound" ? "sound" : "style"} changes to
      </span>
      <div className="segmented wide">
        <button
          className={everyClip ? "active" : ""}
          aria-pressed={everyClip}
          onClick={() => onScope("all")}
        >
          All clips
        </button>
        <button
          disabled={!clip}
          className={everyClip ? "" : "active"}
          aria-pressed={!everyClip}
          onClick={() => onScope("clip")}
        >
          This clip
        </button>
      </div>
      <p className="hint">
        {everyClip
          ? "Changes apply to every clip."
          : "Changes affect this clip only."}
      </p>
      {own && (
        <div className={styles.links}>
          <button className="text-link" onClick={onReset}>
            {kind === "sound"
              ? "Use the project's sound for this clip"
              : "Use project defaults for this clip"}
          </button>
          {hasOwnStyle(own) && (
            <button className="text-link" onClick={onStyleToAll}>
              Copy its {kind === "sound" ? "sound" : "style"} to all clips
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ClipDetails({
  clip,
  updateClip,
  onDelete,
}: {
  clip: Clip;
  updateClip: (changes: Partial<Clip>) => void;
  onDelete: () => void;
}) {
  return (
    <>
      <div className="divider" />
      <label className="field-label" htmlFor="clip-title">
        Clip title
      </label>
      <input
        id="clip-title"
        value={clip.title}
        maxLength={150}
        onChange={(event) => updateClip({ title: event.target.value })}
      />
      <button className="text-link danger-link" onClick={onDelete}>
        <Trash2 size={13} /> Delete clip
      </button>
    </>
  );
}
