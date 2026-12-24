"use client";
import { useEffect, useMemo, useRef } from "react";
import { Check, Download, LoaderCircle, Share2 } from "lucide-react";
import { projectForClip } from "@/lib/appearance";
import { nameOfLanguage } from "@/lib/caption-languages";
import { outputDuration } from "@/lib/cuts";
import { exportSize, type ExportResolution } from "@/lib/export-settings";
import {
  languageChoices,
  nameIn,
  shapeChoices,
  tellApart,
  type BatchVideo,
  type LanguageChoice,
  type Several,
  type ShapeChoice,
} from "@/lib/export-shapes";
import { formatTime } from "@/lib/transcript";
import {
  ASPECTS,
  isDrawn,
  type Aspect,
  type Clip,
  type Project,
} from "@/lib/types";
import { FrameThumb } from "./frame-thumb";
import { stillTime } from "./use-source-stills";
import styles from "./batch-export-dialog.module.css";

const ratio = (aspect: Aspect) => aspect.replace(":", "/");

type Picking<Choice> = {
  project: Project;
  chosen: readonly Choice[];
  disabled: boolean;
  /** Finished videos would have no place in a batch that has only these. */
  loses: (rest: Choice[]) => boolean;
  onChange: (chosen: Choice[]) => void;
};

/** Everything that a batch can have several of, with a button for each. */
function Choices<Choice extends string>({
  label,
  options,
  chosen,
  disabled,
  loses,
  onChange,
}: Omit<Picking<Choice>, "project"> & {
  label: string;
  options: { value: Choice; name: string; about?: string; shape?: Aspect }[];
}) {
  return (
    <>
      <span className="field-label">{label}</span>
      <div className={styles.choices} role="group" aria-label={label}>
        {options.map(({ value, name, about, shape }) => {
          const isChosen = chosen.includes(value);
          const rest = chosen.filter((other) => other !== value);
          return (
            <button
              key={value}
              aria-pressed={isChosen}
              disabled={disabled || (isChosen && loses(rest))}
              onClick={() => onChange(isChosen ? rest : [...chosen, value])}
            >
              {shape && <i style={{ aspectRatio: ratio(shape) }} />}
              <span>
                <strong>{name}</strong> {about}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** The shapes that a batch makes of every clip. */
export function ShapePicker({ project, ...picking }: Picking<ShapeChoice>) {
  const { own, others } = useMemo(
    () => shapeChoices(project, project.clips),
    [project],
  );
  const edited = { about: own ?? "Each in its own shape", shape: own };
  return (
    <Choices
      {...picking}
      label="Shapes"
      options={[
        { value: "own", name: "As edited", ...edited },
        ...others.map(({ aspect, label }) => ({
          ...{ value: aspect, name: aspect, about: label, shape: aspect },
        })),
      ]}
    />
  );
}

/** The languages that it makes them in, once there are several. */
export function LanguagePicker({
  project,
  ...picking
}: Picking<LanguageChoice>) {
  const { own, others } = useMemo(
    () => languageChoices(project, project.clips),
    [project],
  );
  if (!others.length) return null;
  const edited = own?.map((language) => nameIn(project, language)).join(" + ");
  return (
    <Choices
      {...picking}
      label="Languages"
      options={[
        {
          value: "own",
          name: "As edited",
          about: edited ?? "Each in its own language",
        },
        ...others.map((language) => {
          const name = nameIn(project, language);
          const said = nameOfLanguage(language);
          return { value: language, name, about: said === name ? "" : said };
        }),
      ]}
    />
  );
}

/** One frame of a video, drawn by the renderer that will export it. */
function VideoThumb({
  project,
  video,
  still,
}: {
  project: Project;
  video: BatchVideo;
  still?: HTMLCanvasElement | null;
}) {
  const styled = useMemo(
    () => projectForClip(project, video.clip),
    [project, video.clip],
  );
  return (
    <span
      className={styles.picture}
      style={{ aspectRatio: ratio(video.aspect) }}
    >
      {(still || isDrawn(project)) && (
        <FrameThumb
          project={styled}
          clip={video.clip}
          time={stillTime(video.clip)}
          picture={still}
          height={ASPECTS[video.aspect] > 1 ? 144 : 216}
        />
      )}
    </span>
  );
}

export type VideoState = {
  /** Between 0 and 1 while it is being made. */
  progress?: number;
  /** It is in a folder, and there is nothing left to do with it. */
  saved?: boolean;
  onDownload?: () => void;
  onShare?: () => void;
};

/** What became of a video so far, and what to do with it. */
function VideoTools({
  name,
  state: { progress, saved, onDownload, onShare },
}: {
  name: string;
  state: VideoState;
}) {
  if (progress !== undefined)
    return (
      <span className="batch-status">
        <LoaderCircle size={14} className="spin" aria-hidden="true" />
        {Math.round(progress * 100)}%
      </span>
    );
  if (saved)
    return (
      <span className="batch-status">
        <Check size={14} aria-hidden="true" /> Saved
      </span>
    );
  if (!onDownload) return null;
  return (
    <>
      {onShare && (
        <button
          className="icon-button"
          aria-label={`Share ${name}`}
          onClick={onShare}
        >
          <Share2 size={16} />
        </button>
      )}
      <button
        className="icon-button"
        aria-label={`Download ${name}`}
        onClick={onDownload}
      >
        <Download size={16} />
      </button>
    </>
  );
}

/** A clip in the list of a batch, with every video that it becomes. */
export function BatchClip({
  project,
  clip,
  videos,
  resolution,
  checked,
  disabled,
  several,
  still,
  stateOf,
  onToggle,
}: {
  project: Project;
  clip: Clip;
  /** What it becomes, or would become if it was chosen. */
  videos: BatchVideo[];
  /** Absent for files without a picture. */
  resolution?: ExportResolution;
  checked: boolean;
  disabled: boolean;
  /** Where a clip becomes several videos, each of them says which it is. */
  several: Several;
  still?: HTMLCanvasElement | null;
  stateOf: (video: BatchVideo) => VideoState;
  onToggle: (checked: boolean) => void;
}) {
  // They stay in a list, although a clip may have only one that is new.
  const areMany = several.shapes || several.languages;
  const only = areMany ? undefined : videos.at(0);
  const states = videos.map(stateOf);
  const active = states.some(({ progress }) => progress !== undefined);
  const done =
    states.length > 0 &&
    states.every(({ onDownload, saved }) => onDownload || saved);
  const size = only && resolution && exportSize(only.aspect, resolution);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (active) void row.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <li
      ref={row}
      className={`batch-item ${styles.clip} ${active ? "batch-active" : ""} ${checked ? "" : styles.left}`}
    >
      <label>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onToggle(event.target.checked)}
        />
        {only && <VideoThumb project={project} video={only} still={still} />}
        <span>
          <strong>{clip.title}</strong>
          <small>
            {formatTime(clip.start)} – {formatTime(clip.end)}
            {size && ` · ${size.width} × ${size.height}`}
          </small>
        </span>
      </label>
      {done && !states[0].saved && <Check size={16} aria-label="Finished" />}
      {only && (done || active) ? (
        <VideoTools name={clip.title} state={states[0]} />
      ) : (
        !done && (
          <span className="batch-status">
            {formatTime(outputDuration(clip))}
          </span>
        )
      )}
      {areMany && checked && (
        <ul className={styles.videos} aria-label={`Videos of ${clip.title}`}>
          {videos.map((video, index) => {
            const which = tellApart(project, video, several);
            return (
              <li key={video.key}>
                <VideoThumb project={project} video={video} still={still} />
                <span className={styles.tools}>
                  <span>{which.join(" · ")}</span>
                  <VideoTools
                    name={[clip.title, ...which].join(", ")}
                    state={states[index]}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}
