"use client";
import {
  AudioLines,
  Captions,
  Crop,
  Images,
  LayoutTemplate,
  MessageSquareText,
  Scissors,
  Sparkles,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { ownSettings, type SettingsKind } from "@/lib/appearance";
import type { StyleTemplate } from "@/lib/style-templates";
import type { Clip, Project, VisualSettings } from "@/lib/types";
import { BrollPanel } from "./broll-panel";
import { CaptionControls, type EmphasisControls } from "./caption-controls";
import { CoverMaker } from "./cover-maker";
import { EffectsPanel } from "./effects-panel";
import type { FrameSource } from "./frame-thumb";
import { FramingControls } from "./framing-controls";
import { PostPanel } from "./post-panel";
import type { Settings } from "./settings";
import { SoundPanel, type SoundTools } from "./sound-panel";
import { TemplatesPanel } from "./templates-panel";
import { TightenPanel, type ListeningControls } from "./tighten-panel";
import type { BrollTools } from "./use-broll";
import type { PostTools } from "./use-posts";
import styles from "./inspector.module.css";

export const INSPECTOR_TABS = [
  { id: "templates", label: "Templates", Icon: LayoutTemplate },
  { id: "captions", label: "Captions", Icon: Captions },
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
  pictures,
  posts,
  notify,
  seek,
  onPlayFrom,
  update,
  updateStyle,
  updateClip,
  onTemplate,
  onStyleToAll,
  onDeleteClip,
  onTranscribe,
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
  faceFraming: { reason?: string; waiting: boolean; onSuggest: () => void };
  listening: ListeningControls;
  sound: SoundTools;
  pictures: BrollTools;
  posts: PostTools;
  notify: (message: string, undoLabel?: string) => void;
  seek: (time: number) => void;
  onPlayFrom: (time: number) => void;
  update: (changes: Partial<Project>) => boolean;
  /** Follows the "All clips / This clip" choice. */
  updateStyle: (changes: Partial<VisualSettings>) => void;
  updateClip: (changes: Partial<Clip>) => void;
  onTemplate: (template: StyleTemplate) => void;
  /** Gives every clip what this one has decided for itself. */
  onStyleToAll: (kind: SettingsKind) => void;
  onDeleteClip: () => void;
  onTranscribe: () => void;
}) {
  const styling = STYLING.has(tab);
  const kind = tab === "sound" ? "sound" : "picture";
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
      <div className={`inspector-body ${styles.body}`}>
        {tab === "tighten" && (
          <TightenPanel
            project={project}
            clip={clip}
            time={source.time}
            playing={source.playing}
            listening={listening}
            seek={seek}
            onPlayFrom={onPlayFrom}
            onChange={updateClip}
            onTranscribe={onTranscribe}
          />
        )}
        {tab === "broll" && (
          <BrollPanel
            project={project}
            clip={clip}
            time={source.time}
            tools={pictures}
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
            onChange={updateClip}
            onTranscribe={onTranscribe}
          />
        )}
        {tab === "post" && clip && (
          <CoverMaker
            project={styled}
            clip={clip}
            source={source}
            available={listening.available || !!project.demo}
            notify={notify}
          />
        )}
        {styling && (
          <ScopePicker
            clip={clip}
            kind={kind}
            scope={scope}
            onScope={onScope}
            onReset={() =>
              updateClip({
                appearance: ownSettings(
                  clip,
                  kind === "sound" ? "picture" : "sound",
                ),
              })
            }
            onStyleToAll={() => onStyleToAll(kind)}
          />
        )}
        {tab === "templates" && (
          <TemplatesPanel
            project={styled}
            clip={clip}
            source={source}
            onApply={onTemplate}
          />
        )}
        {tab === "captions" && (
          <CaptionControls
            project={styled}
            update={updateStyle}
            notify={notify}
            emphasis={emphasis}
          />
        )}
        {tab === "effects" && (
          <EffectsPanel
            project={styled}
            clip={clip}
            source={source}
            update={updateStyle}
            updateClip={updateClip}
          />
        )}
        {tab === "sound" && (
          <SoundPanel
            project={styled}
            clip={clip}
            tools={sound}
            listening={listening}
            update={updateStyle}
          />
        )}
        {tab === "frame" && (
          <>
            <FramingControls
              project={scope === "clip" && clip ? styled : project}
              update={updateStyle}
              time={source.time}
              playing={source.playing}
              seek={seek}
            />
            <div className="divider" />
            <h4>Face framing</h4>
            <p className="hint">
              Preview a moving crop for the selected clip, then apply its focus
              points. Analysis stays on this device.
            </p>
            <button
              className="button secondary full"
              disabled={!!faceFraming.reason || faceFraming.waiting}
              onClick={faceFraming.onSuggest}
            >
              <Sparkles size={15} /> Suggest face framing
            </button>
            <p className="hint">
              {faceFraming.reason ??
                (faceFraming.waiting
                  ? "Wait for audio processing to finish."
                  : "This clip only · up to 90 seconds · MP4 sources up to 100 MiB.")}
            </p>
          </>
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
      {ownSettings(clip, kind) && (
        <div className={styles.links}>
          <button className="text-link" onClick={onReset}>
            {kind === "sound"
              ? "Use the project's sound for this clip"
              : "Use project defaults for this clip"}
          </button>
          <button className="text-link" onClick={onStyleToAll}>
            Copy its {kind === "sound" ? "sound" : "style"} to all clips
          </button>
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
