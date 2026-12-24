"use client";
import { useId, useState } from "react";
import {
  readExportChoices,
  type ExportKind,
  type ExportSettings,
} from "@/lib/export-choices";
import {
  soundBytes,
  type ExportEngine,
  type ExportResolution,
  type SoundFormat,
  type VideoFormat,
} from "@/lib/export-settings";
import { fileSize } from "@/lib/file-size";
import { Choice } from "./controls";
import styles from "./export-fields.module.css";

const VIDEO: Record<VideoFormat, string> = {
  mp4: "MP4 · to share",
  webm: "WebM · faster",
};
const SOUND: Record<SoundFormat, string> = {
  mp3: "MP3 · plays everywhere",
  m4a: "M4A · small and clear",
  wav: "WAV · to edit it elsewhere",
};
const RESOLUTIONS: Record<ExportResolution, string> = {
  720: "720p · faster",
  1080: "1080p · full HD",
};
const METHODS: Record<ExportEngine, string> = {
  auto: "Automatic",
  capture: "Compatibility recording",
};
/** What has to be there before such a file can be written, if anything. */
export const CONVERTERS: Record<VideoFormat | SoundFormat, string> = {
  mp4: "Browsers that cannot write MP4 themselves first load a converter (31\u00a0MB, once), and take longer.",
  webm: "",
  mp3: "The first time, a converter for it is loaded (31\u00a0MB).",
  m4a: "Browsers that cannot write M4A themselves first load a converter (31\u00a0MB, once).",
  wav: "",
};

/** What the next file is like, beginning with what somebody had before. */
export function useExportSettings(begin: () => Partial<ExportSettings>) {
  const [settings, setSettings] = useState<ExportSettings>(() => ({
    ...readExportChoices(),
    ...{ kind: "video", engine: "auto" },
    ...begin(),
  }));
  const change = (changes: Partial<ExportSettings>) =>
    setSettings((current) => ({ ...current, ...changes }));
  return [settings, change] as const;
}

type Fields = {
  settings: ExportSettings;
  disabled: boolean;
  onChange: (changes: Partial<ExportSettings>) => void;
};

export function KindChoice({
  settings: { kind },
  disabled,
  several = false,
  onChange,
}: Fields & { several?: boolean }) {
  return (
    <div className={styles.kind}>
      <Choice<ExportKind>
        label="What to export"
        value={kind}
        options={[
          { value: "video", label: several ? "Videos" : "Video" },
          { value: "sound", label: "Only the sound" },
        ]}
        disabled={disabled}
        onChange={(kind) => onChange({ kind })}
      />
    </div>
  );
}

export const VideoFormatField = ({
  label = "Video format",
  ...fields
}: Fields & { label?: string }) => (
  <Select
    label={label}
    value={fields.settings.video}
    options={VIDEO}
    disabled={fields.disabled}
    onChange={(video) => fields.onChange({ video })}
  />
);
export const SoundFormatField = ({
  settings: { sound },
  seconds,
  several = false,
  hasChapters,
  disabled,
  onChange,
}: Fields & {
  /** How long all that is heard takes. */
  seconds: number;
  several?: boolean;
  /** Whether there is more than one place to go to in it. */
  hasChapters: boolean;
}) => (
  <>
    <Select
      label="Sound format"
      value={sound}
      options={SOUND}
      disabled={disabled}
      onChange={(sound) => onChange({ sound })}
    />
    <p className="hint">
      Everything that is heard in {several ? "your clips" : "this clip"}
      {seconds > 0 && `, up to ${fileSize(soundBytes(seconds, sound))}`}.{" "}
      {hasChapters &&
        (sound === "wav"
          ? "Chapters only fit into MP3 and M4A files. "
          : `Podcast apps show ${several ? "their" : "its"} chapters. `)}
      {CONVERTERS[sound]}
    </p>
  </>
);
export const ResolutionField = ({ settings, disabled, onChange }: Fields) => (
  <Select
    label="Resolution"
    value={`${settings.resolution}`}
    options={RESOLUTIONS}
    disabled={disabled}
    onChange={(lines) =>
      onChange({ resolution: Number(lines) as ExportResolution })
    }
  />
);
export const MethodField = ({ settings, disabled, onChange }: Fields) => (
  <Select
    label="Export method"
    value={settings.engine}
    options={METHODS}
    disabled={disabled}
    onChange={(engine) => onChange({ engine })}
  />
);

function Select<Value extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: Value;
  /** What each of them is called. */
  options: Record<Value, string>;
  disabled: boolean;
  onChange: (value: Value) => void;
}) {
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as Value)}
      >
        {Object.entries<string>(options).map(([option, name]) => (
          <option key={option} value={option}>
            {name}
          </option>
        ))}
      </select>
    </div>
  );
}
