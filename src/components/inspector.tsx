"use client";
import {
  Captions,
  Crop,
  Images,
  LayoutTemplate,
  Scissors,
  Sparkles,
  Trash2,
  WandSparkles,
} from "lucide-react";
import type { StyleTemplate } from "@/lib/style-templates";
import type { Clip, Project, VisualSettings } from "@/lib/types";
import { BrollPanel } from "./broll-panel";
import { CaptionControls, type EmphasisControls } from "./caption-controls";
import { EffectsPanel } from "./effects-panel";
import type { FrameSource } from "./frame-thumb";
import { FramingControls } from "./framing-controls";
import type { Settings } from "./settings";
import { TemplatesPanel } from "./templates-panel";
import { TightenPanel, type ListeningControls } from "./tighten-panel";
import styles from "./inspector.module.css";

export const INSPECTOR_TABS = [
  { id: "templates", label: "Templates", Icon: LayoutTemplate },
  { id: "captions", label: "Captions", Icon: Captions },
  { id: "frame", label: "Layout", Icon: Crop },
  { id: "effects", label: "Effects", Icon: WandSparkles },
  { id: "tighten", label: "Tighten", Icon: Scissors },
  { id: "broll", label: "B-roll", Icon: Images },
] as const;
export type InspectorTab = (typeof INSPECTOR_TABS)[number]["id"];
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
  notify: (message: string) => void;
  seek: (time: number) => void;
  onPlayFrom: (time: number) => void;
  update: (changes: Partial<Project>) => void;
  /** Follows the "All clips / This clip" choice. */
  updateStyle: (changes: Partial<VisualSettings>) => void;
  updateClip: (changes: Partial<Clip>) => void;
  onTemplate: (template: StyleTemplate) => void;
  onStyleToAll: () => void;
  onDeleteClip: () => void;
  onTranscribe: () => void;
}) {
  const styling = tab !== "tighten" && tab !== "broll";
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
            settings={settings}
            notify={notify}
            onChange={(broll) => update({ broll })}
          />
        )}
        {styling && (
          <ScopePicker
            clip={clip}
            scope={scope}
            onScope={onScope}
            onReset={() => updateClip({ appearance: undefined })}
            onStyleToAll={onStyleToAll}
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
            notify={notify}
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
  scope,
  onScope,
  onReset,
  onStyleToAll,
}: {
  clip?: Clip;
  scope: StyleScope;
  onScope: (scope: StyleScope) => void;
  onReset: () => void;
  onStyleToAll: () => void;
}) {
  const everyClip = !clip || scope === "all";
  return (
    <div className="style-scope">
      <span className="field-label">Apply style changes to</span>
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
      {clip?.appearance && (
        <div className={styles.links}>
          <button className="text-link" onClick={onReset}>
            Use project defaults for this clip
          </button>
          <button className="text-link" onClick={onStyleToAll}>
            Copy its style to all clips
          </button>
        </div>
      )}
    </div>
  );
}

function ClipDetails({
  clip,
  notify,
  updateClip,
  onDelete,
}: {
  clip: Clip;
  notify: (message: string) => void;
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
      {clip.hook && (
        <div className="hook-card">
          <span>
            <Sparkles size={12} /> SUGGESTED POST HOOK
          </span>
          <p>{clip.hook}</p>
          <button
            className="text-link"
            onClick={() =>
              navigator.clipboard
                .writeText(clip.hook!)
                .then(() => notify("Hook copied."))
                .catch(() =>
                  notify(
                    "Clipboard is unavailable. Select and copy the hook text.",
                  ),
                )
            }
          >
            Copy hook
          </button>
        </div>
      )}
      <button className="text-link danger-link" onClick={onDelete}>
        <Trash2 size={13} /> Delete clip
      </button>
    </>
  );
}
