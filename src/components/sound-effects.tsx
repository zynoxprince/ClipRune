"use client";
import { useId, useRef, useState } from "react";
import { AudioLines, FileAudio, Plus, Trash2, Volume2 } from "lucide-react";
import { addedSounds, soundsIn } from "@/lib/clip-sounds";
import { outputTimeAt } from "@/lib/cuts";
import { SOUND_FILES } from "@/lib/dropped-file";
import {
  EFFECTS,
  extentOf,
  soundKey,
  soundName,
  type EffectGroup,
  type Extent,
} from "@/lib/effect-sounds";
import { longestSound, SHORTEST_SOUND, withLength } from "@/lib/sound-edits";
import { SOUND_DEFAULTS } from "@/lib/sound-mix";
import { HAPPENINGS } from "@/lib/sound-settings";
import { formatTime } from "@/lib/transcript";
import type {
  Clip,
  ClipSound,
  Happening,
  Project,
  SoundChoice,
  SoundSettings,
} from "@/lib/types";
import { Choice, Slider } from "./controls";
import { ItemControls } from "./item-controls";
import { PreparingFile } from "./preparing";
import type { MusicLibrary } from "./use-music";
import type { SoundEffectTools } from "./use-sounds";
import list from "./clip-items.module.css";
import inspector from "./inspector.module.css";
import styles from "./sound-effects.module.css";

const GROUPS: { value: EffectGroup | "yours"; label: string }[] = [
  { value: "move", label: "Move" },
  { value: "notice", label: "Notice" },
  { value: "react", label: "React" },
  { value: "yours", label: "Yours" },
];
const KINDS: Record<Happening, string> = {
  jumps: "Between moments",
  views: "Changes of view",
  pictures: "Pictures",
  texts: "Texts",
  emoji: "Emoji",
};
/** Sliders for sounds that can go on end here. The timeline has more room. */
const LONG = 10;
const hundredths = (seconds: number) => Math.round(seconds * 100) / 100;

/** Short sounds over a clip: by themselves, or put there by hand. */
export function SoundEffects({
  project,
  clip,
  tools,
  library,
  problems,
  update,
  onShow,
  onPlayFrom,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  clip?: Clip;
  tools: SoundEffectTools;
  library: MusicLibrary;
  /** Why some of the sounds in the clip cannot be heard, by their keys. */
  problems: ReadonlyMap<string, string>;
  update: (changes: Partial<SoundSettings>) => void;
  /** Opens a sound and goes to its moment. */
  onShow: (id: string) => void;
  onPlayFrom: (time: number) => void;
}) {
  const { soundFor = [], soundVolume = SOUND_DEFAULTS.soundVolume } = project;
  const sounds = clip ? soundsIn(clip) : [];
  return (
    <>
      <label className="check-row">
        <input
          type="checkbox"
          checked={soundFor.length > 0}
          onChange={(event) =>
            update({ soundFor: event.target.checked ? [...HAPPENINGS] : [] })
          }
        />
        <span>
          Sounds where something happens
          <small>
            A whoosh between moments, a swish with pictures, a pop with texts
            and emoji
          </small>
        </span>
      </label>
      {soundFor.length > 0 && (
        <ByThemselves
          project={project}
          clip={clip}
          soundFor={soundFor}
          onChange={(soundFor) => update({ soundFor })}
          onTakeOver={tools.takeOver}
        />
      )}
      {(soundFor.length > 0 || sounds.length > 0) && (
        <Slider
          label="Volume of all sounds"
          value={soundVolume}
          min={0}
          max={100}
          onChange={(soundVolume) => update({ soundVolume })}
        />
      )}
      <SoundShelf clip={clip} tools={tools} library={library} />
      {clip && sounds.length > 0 && (
        <ul className={list.list} aria-label="Sounds in this clip">
          {sounds.map((item) => {
            const isOpen = tools.opened === item.id;
            const extent = extentOf(item.sound, library.sounds);
            const problem = problems.get(soundKey(item.sound));
            return (
              <li key={item.id} className={isOpen ? list.open : ""}>
                <button
                  className={list.item}
                  aria-expanded={isOpen}
                  onClick={() => (isOpen ? tools.open() : onShow(item.id))}
                >
                  <i aria-hidden="true">
                    <AudioLines size={17} />
                  </i>
                  <span>
                    <strong dir="auto">{soundName(item.sound)}</strong>
                    <small>
                      {problem ? (
                        <em>Cannot be heard</em>
                      ) : (
                        `${formatTime(outputTimeAt(clip, item.time), true)} · ${(item.seconds ?? extent.seconds).toFixed(1)} s`
                      )}
                    </small>
                  </span>
                </button>
                {isOpen && (
                  <SoundControls
                    item={item}
                    extent={extent}
                    problem={problem}
                    others={project.clips.length > 1}
                    tools={tools}
                    library={library}
                    onPlayFrom={onPlayFrom}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Which of all that happens in the picture has a sound. */
function ByThemselves({
  project,
  clip,
  soundFor,
  onChange,
  onTakeOver,
}: {
  project: Project;
  clip?: Clip;
  soundFor: readonly Happening[];
  onChange: (soundFor: Happening[]) => void;
  onTakeOver: () => void;
}) {
  const added = clip ? addedSounds(project, clip) : [];
  const [one] = added;
  return (
    <>
      <div className={styles.kinds} role="group" aria-label="What has a sound">
        {HAPPENINGS.map((kind) => {
          const isOn = soundFor.includes(kind);
          return (
            <button
              key={kind}
              aria-pressed={isOn}
              onClick={() =>
                onChange(
                  isOn
                    ? soundFor.filter((other) => other !== kind)
                    : HAPPENINGS.filter(
                        (other) => other === kind || soundFor.includes(other),
                      ),
                )
              }
            >
              {KINDS[kind]}
            </button>
          );
        })}
      </div>
      {clip && (
        <p className="hint">
          {!one
            ? "There is nothing of that in this clip yet."
            : added.length === 1
              ? `One comes in this clip: “${soundName(one.sound)}” at ${formatTime(one.time, true)}. `
              : `${added.length} of them come in this clip. `}
          {one && (
            <button className="text-link" onClick={onTakeOver}>
              Change {added.length === 1 ? "it" : "them"} by hand
            </button>
          )}
        </p>
      )}
    </>
  );
}

/** All sounds to choose from: listen to them, and put them into the clip. */
function SoundShelf({
  clip,
  tools,
  library,
}: {
  clip?: Clip;
  tools: SoundEffectTools;
  library: MusicLibrary;
}) {
  const [group, setGroup] = useState(GROUPS[0].value);
  const { sounds: own = [] } = library;
  const shown =
    group === "yours"
      ? own.map(({ id, name }) => ({ id, name, sound: { id, name } }))
      : EFFECTS.filter((effect) => effect.group === group).map(
          ({ id, name }) => ({ id, name, sound: id }),
        );
  return (
    <>
      <div className={styles.groups}>
        <Choice
          label="Kinds of sounds"
          value={group}
          options={GROUPS}
          onChange={setGroup}
        />
      </div>
      {shown.length > 0 && (
        <ul className={styles.shelf} aria-label="Sounds to choose from">
          {shown.map(({ id, name, sound }) => (
            <li key={id}>
              <button
                aria-label={`Hear ${name}`}
                title={`Listen to “${name}”`}
                onClick={() => tools.hear(sound)}
              >
                <Volume2 size={13} aria-hidden="true" />
                <span dir="auto">{name}</span>
              </button>
              <button
                aria-label={`Add ${name} at the playhead`}
                title="Add it at the playhead"
                disabled={!clip}
                onClick={() => tools.add(sound)}
              >
                <Plus size={15} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {group === "yours" ? (
        <SoundFile tools={tools} library={library} />
      ) : (
        <p className="hint">
          {clip
            ? "Listen to a sound, or add it at the playhead. You can also add them while the clip plays."
            : "Select a clip to add sounds to it."}
        </p>
      )}
    </>
  );
}

/** Takes in a sound of somebody's own, or the file of one that is missing. */
function SoundFile({
  tools,
  library: { adding, preparation, cancel, problem },
  missing,
}: {
  tools: SoundEffectTools;
  library: MusicLibrary;
  missing?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      {problem?.about === "sound" && (
        <p className="error-text">{problem.text}</p>
      )}
      <input
        ref={input}
        className="sr-only"
        type="file"
        tabIndex={-1}
        accept={SOUND_FILES}
        aria-label="Sound file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          // What is wrong with a file is shown above.
          if (file) tools.addFile(file, missing).catch(() => {});
        }}
      />
      <button
        className={`button secondary full ${inspector.addMusic}`}
        disabled={!!adding}
        onClick={() => input.current?.click()}
      >
        <FileAudio size={15} aria-hidden="true" />
        {adding === "sound"
          ? "Reading your sound…"
          : missing
            ? "Choose the file again"
            : "Add a sound of your own"}
      </button>
      {adding === "sound" && <PreparingFile {...{ preparation, cancel }} />}
      {!missing && (
        <p className="hint">
          Nearly any sound file, up to 30 seconds. It stays on this device. Only
          use sounds that you may publish.
        </p>
      )}
    </>
  );
}

function SoundControls({
  item,
  extent,
  problem,
  others,
  tools,
  library,
  onPlayFrom,
}: {
  item: ClipSound;
  extent: Extent;
  problem?: string;
  /** Whether there are clips that could have this sound, too. */
  others: boolean;
  tools: SoundEffectTools;
  library: MusicLibrary;
  onPlayFrom: (time: number) => void;
}) {
  const id = useId();
  const { sound, volume = 100 } = item;
  const { sounds: own = [] } = library;
  const key = soundKey(sound);
  const file = typeof sound === "string" ? undefined : sound;
  const isLost =
    !!file && !!library.sounds && !own.some(({ id }) => id === key);
  // Steps of the slider, which begin at its left end.
  const seconds = hundredths(item.seconds ?? extent.seconds);
  const longest = hundredths(Math.min(LONG, longestSound(extent)));
  const files: SoundChoice[] = own.map(({ id, name }) => ({ id, name }));
  if (file && isLost) files.unshift(file);
  return (
    <ItemControls inView={tools.wanted}>
      {isLost ? (
        <>
          <p className="error-text">
            “{file.name}” is not on this device. Choose the file again, or
            another sound.
          </p>
          <SoundFile tools={tools} library={library} missing={key} />
        </>
      ) : (
        problem && <p className="error-text">{problem}</p>
      )}
      <label className="field-label" htmlFor={id}>
        Sound
      </label>
      <select
        id={id}
        value={key}
        onChange={({ target }) => {
          const chosen =
            files.find((sound) => soundKey(sound) === target.value) ??
            EFFECTS.find(({ id }) => id === target.value)?.id;
          if (chosen) tools.replace(item.id, chosen);
        }}
      >
        {GROUPS.map(({ value, label }) => {
          const options =
            value === "yours"
              ? files
              : EFFECTS.filter(({ group }) => group === value).map(
                  ({ id }) => id,
                );
          return (
            options.length > 0 && (
              <optgroup key={value} label={label}>
                {options.map((sound) => (
                  <option key={soundKey(sound)} value={soundKey(sound)}>
                    {soundName(sound)}
                  </option>
                ))}
              </optgroup>
            )
          );
        })}
      </select>
      <Slider
        label="Volume"
        value={volume}
        min={0}
        max={200}
        step={5}
        onChange={(volume) =>
          tools.change(item.id, { volume: volume === 100 ? undefined : volume })
        }
      />
      {/* Nobody knows how long a missing file is. */}
      {!isLost && (
        <Slider
          label="Lasts"
          value={seconds}
          min={SHORTEST_SOUND}
          max={Math.max(seconds, longest)}
          step={0.01}
          text={`${seconds.toFixed(1)} s${item.seconds ? "" : " · all of it"}`}
          onChange={(length) =>
            tools.change(item.id, {
              seconds: withLength(item, length, extent).seconds,
            })
          }
        />
      )}
      <div className={list.actions}>
        <button
          className="text-link"
          onClick={() => onPlayFrom(tools.before(item))}
        >
          Play it in the clip
        </button>
        <button className="text-link" onClick={() => tools.moveHere(item)}>
          Move it to the playhead
        </button>
        {others && (
          <button className="text-link" onClick={() => tools.copyToAll(item)}>
            Add it to every clip
          </button>
        )}
        <button className="text-link" onClick={() => tools.remove(item.id)}>
          <Trash2 size={12} aria-hidden="true" /> Remove
        </button>
      </div>
    </ItemControls>
  );
}
