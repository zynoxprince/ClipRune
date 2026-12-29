"use client";
import { useRef } from "react";
import { AudioLines, Mic, Music } from "lucide-react";
import { keptRanges, outputDuration } from "@/lib/cuts";
import type { Hidden } from "@/lib/bleep-times";
import { SOUND_FILES } from "@/lib/dropped-file";
import { soundKey } from "@/lib/effect-sounds";
import { DISTURBING, noiseBelowVoice } from "@/lib/noise-level";
import { knowsSpeech, loudnessGain, SOUND_DEFAULTS } from "@/lib/sound-mix";
import { formatTime } from "@/lib/transcript";
import {
  sourceWord,
  type Clip,
  type NoiseChoice,
  type Project,
  type SoundSettings,
} from "@/lib/types";
import { BleepControls } from "./bleep-controls";
import { Choice, Slider } from "./controls";
import { NotHeard } from "./not-heard";
import { PreparingFile } from "./preparing";
import { Section } from "./section";
import { SoundEffects } from "./sound-effects";
import type { ListeningControls } from "./tighten-panel";
import type { BleepTools } from "./use-bleeps";
import type { MusicLibrary } from "./use-music";
import type { SoundEffectTools } from "./use-sounds";
import type { PlaceInClip } from "./word-picker";
import styles from "./inspector.module.css";

export type SoundTools = {
  library: MusicLibrary;
  /** Play a new file under the clips, or the file of a missing track. */
  onAddMusic: (file: File, missing?: string) => void;
  /** The chosen track is not on this device. */
  missing: boolean;
  error?: string;
  effects: SoundEffectTools;
  /** Why some of the sounds in the clip cannot be heard, by their keys. */
  problems: ReadonlyMap<string, string>;
  /** Opens a sound and goes to its moment. */
  onShow: (id: string) => void;
  bleeps: BleepTools;
  /** The same for something that nobody gets to hear. */
  onShowBleep: (item: Hidden) => void;
  /** Goes to where lists of such words are chosen. */
  onFindBleeps: () => void;
  /** Lets somebody talk while the clip plays. */
  onTalkOver: () => void;
  /** Gives the source the sound of a recorder that was on meanwhile. */
  onSeparate: () => void;
};

export function SoundPanel({
  project,
  clip,
  tools,
  listening,
  place,
  update,
  onPlayFrom,
  onTranscribe,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  clip?: Clip;
  tools: SoundTools;
  listening: ListeningControls;
  place: PlaceInClip;
  update: (changes: Partial<SoundSettings>) => void;
  onPlayFrom: (time: number) => void;
  onTranscribe: () => void;
}) {
  const { evenLoudness = false, mono = false, noise = "keep" } = project;
  const { fadeIn = 0, fadeOut = 0, bleep = "keep", music } = project;
  const { volume = SOUND_DEFAULTS.volume } = project;
  const voices = [
    evenLoudness && "Evened out",
    noise !== "keep" && "Less noise",
    mono && "Both sides",
    volume !== SOUND_DEFAULTS.volume && `${volume}%`,
  ].filter((change) => !!change);
  const isLost = !!clip?.sounds?.some(({ sound }) =>
    tools.problems.has(soundKey(sound)),
  );
  const placed = clip?.sounds?.length ?? 0;
  const happens = !!project.soundFor?.length;
  const { length: bleeped } = tools.bleeps.hidden;
  const fades = [
    fadeIn && `${fadeIn} s in`,
    fadeOut && `${fadeOut} s out`,
  ].filter((fade) => !!fade);
  return (
    <>
      <Section
        id="sound.voices"
        title="Voices"
        state={voices.join(", ") || "As recorded"}
        changed={voices.length > 0}
      >
        {project.demo && (
          <p className="hint">
            The sample has no voice to work on. Your own videos do.
          </p>
        )}
        <label className="check-row">
          <input
            type="checkbox"
            disabled={project.demo}
            checked={evenLoudness}
            onChange={(event) => update({ evenLoudness: event.target.checked })}
          />
          <span>
            Even out loudness
            <small>
              {evenLoudness
                ? levelingNote(project, clip, listening)
                : "Brings quiet and loud voices closer together, and makes clips as loud as other posts"}
            </small>
          </span>
        </label>
        {evenLoudness && <NotHeard listening={listening} />}
        {!project.demo && (
          <>
            <span className="field-label">Background noise</span>
            <Choice<NoiseChoice>
              label="Background noise"
              value={noise}
              options={[
                { value: "keep", label: "Keep" },
                { value: "reduce", label: "Reduce" },
                { value: "remove", label: "Remove" },
              ]}
              onChange={(noise) => update({ noise })}
            />
            <p className="hint">{noiseNote(project, clip)}</p>
          </>
        )}
        <Slider
          label="Original sound"
          disabled={project.demo}
          value={volume}
          min={0}
          max={200}
          step={5}
          onChange={(volume) => update({ volume })}
        />
        <label className={`check-row ${styles.apart}`}>
          <input
            type="checkbox"
            disabled={project.demo}
            checked={mono}
            onChange={(event) => update({ mono: event.target.checked })}
          />
          <span>
            Same sound on both sides
            <small>For a microphone that is only heard left or right</small>
          </span>
        </label>
      </Section>
      <Section
        id="sound.music"
        title="Music"
        state={music?.name ?? "None"}
        changed={!!music}
        problem={
          tools.missing
            ? "File is missing"
            : tools.error
              ? "Cannot be read"
              : undefined
        }
      >
        <MusicControls
          project={project}
          clip={clip}
          tools={tools}
          update={update}
        />
      </Section>
      <Section
        id="sound.effects"
        title="Sound effects"
        state={
          placed ? `${placed} in this clip` : happens ? "By themselves" : "None"
        }
        changed={placed > 0 || happens}
        problem={isLost ? "Some cannot be heard" : undefined}
      >
        <SoundEffects
          project={project}
          clip={clip}
          tools={tools.effects}
          library={tools.library}
          problems={tools.problems}
          update={update}
          onShow={tools.onShow}
          onPlayFrom={onPlayFrom}
        />
      </Section>
      <Section
        id="sound.voice-over"
        title="Voice-over"
        state={project.voiceOver ? "Added" : undefined}
        changed
      >
        <button
          className="button secondary full"
          disabled={project.demo || !clip}
          onClick={tools.onTalkOver}
        >
          <Mic size={15} aria-hidden="true" />
          Record a voice-over
        </button>
        <p className="hint">
          {project.demo
            ? "Import a video to talk over it."
            : clip
              ? `Talk while this clip plays, or add a file with your voice. It becomes a part of the ${sourceWord(project)}, so captions and cuts work with it.`
              : "Select a clip to talk over it."}
        </p>
      </Section>
      <Section
        id="sound.bleeps"
        title="Bleep words"
        state={
          bleeped
            ? `${bleeped.toLocaleString("en-US")} in this clip`
            : bleep === "keep"
              ? "None"
              : "None in this clip"
        }
        changed={bleeped > 0}
      >
        <BleepControls
          project={project}
          clip={clip}
          tools={tools.bleeps}
          place={place}
          update={update}
          onShow={tools.onShowBleep}
          onPlayFrom={onPlayFrom}
          onTranscribe={onTranscribe}
        />
      </Section>
      <Section
        id="sound.separate"
        title="Separate recording"
        state={project.separateSound ? "In use" : undefined}
        changed
      >
        <button
          className="button secondary full"
          disabled={project.demo}
          onClick={tools.onSeparate}
        >
          <AudioLines size={15} aria-hidden="true" />
          Use a separate recording
        </button>
        <p className="hint">
          {project.demo
            ? "Import a video to give it the sound of a recorder."
            : project.audioOnly
              ? "Was a better microphone on at the same time? Its sound takes the place of the one here, in step with it."
              : "Was a recorder, a phone or a wireless microphone on while you filmed? Its sound takes the place of the camera’s, in step with the picture."}
        </p>
      </Section>
      <Section
        id="sound.fades"
        title="Fades"
        state={fades.join(", ") || "Off"}
        changed={fades.length > 0}
      >
        <Slider
          label="Fade in"
          value={fadeIn}
          min={0}
          max={5}
          step={0.25}
          text={fadeIn ? `${fadeIn} s` : "Off"}
          onChange={(fadeIn) => update({ fadeIn })}
        />
        <Slider
          label="Fade out"
          value={fadeOut}
          min={0}
          max={5}
          step={0.25}
          text={fadeOut ? `${fadeOut} s` : "Off"}
          onChange={(fadeOut) => update({ fadeOut })}
        />
      </Section>
    </>
  );
}

/** What happens to the noise, or how much there is if nothing does. */
function noiseNote({ noise = "keep", waveform }: Project, clip?: Clip) {
  if (noise === "reduce")
    return "The noise gets 12 dB quieter, and voices stay natural.";
  if (noise === "remove")
    return "The noise gets 24 dB quieter. If music or soft words in the recording suffer, choose Reduce.";
  const below = clip && noiseBelowVoice(waveform, clip);
  if (below === undefined)
    return "ClipRune can turn down what sounds the same all the time: a fan, hiss, hum, a street. People who talk stay.";
  return below < DISTURBING
    ? `People hear the noise in this clip. It is only ${Math.round(below)} dB quieter than the voices.`
    : "This clip has next to no noise.";
}

/** What leveling does to this clip, or what it still waits for. */
function levelingNote(
  project: Project,
  clip: Clip | undefined,
  { busy, share, available, failure }: ListeningControls,
) {
  const { waveform } = project;
  const source = sourceWord(project);
  if (busy)
    return `Listening to how loud this ${source} is… ${Math.round(share * 100)}%`;
  if (!waveform?.loudness)
    return failure
      ? "Not evened out yet"
      : waveform && available
        ? `The sound of this ${source} could not be measured, so it stays as recorded`
        : `Attach the source ${source}, so ClipRune can measure how loud it is`;
  if (!clip) return "Every clip gets as loud as other posts";
  const gain = loudnessGain(waveform, clip);
  if (gain === undefined) return "This clip is silent";
  const change = Math.round(Math.abs(gain));
  return change
    ? `Makes this clip ${change} dB ${gain > 0 ? "louder" : "quieter"}, as loud as other posts`
    : "This clip is about as loud as other posts already";
}

function MusicControls({
  project,
  clip,
  tools: { library, onAddMusic, missing, error },
  update,
}: {
  project: Project;
  clip?: Clip;
  tools: SoundTools;
  update: (changes: Partial<SoundSettings>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { music, musicStart = 0 } = project;
  const { tracks = [], adding, preparation, cancel, problem } = library;
  const trouble = problem && problem.about !== "sound" ? problem.text : error;
  const track = tracks.find(({ id }) => id === music?.id);
  const length = track ? track.to - track.from : 0;
  const repeats =
    !!clip &&
    keptRanges(clip).length > 0 &&
    outputDuration(clip) > length - musicStart;
  return (
    <>
      {(tracks.length > 0 || music) && (
        <select
          aria-label="Music track"
          value={music?.id ?? ""}
          onChange={(event) => {
            const chosen = tracks.find(({ id }) => id === event.target.value);
            update({
              music: chosen ? { id: chosen.id, name: chosen.name } : null,
              musicStart: 0,
            });
          }}
        >
          <option value="">No music</option>
          {music && !track && <option value={music.id}>{music.name}</option>}
          {tracks.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      )}
      {missing && (
        <p className="error-text">
          “{music?.name}” is not on this device. Choose the file again, or
          another track.
        </p>
      )}
      {trouble && <p className="error-text">{trouble}</p>}
      <input
        ref={input}
        className="sr-only"
        type="file"
        tabIndex={-1}
        accept={SOUND_FILES}
        aria-label="Music file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onAddMusic(file, missing ? music?.id : undefined);
        }}
      />
      <button
        className={`button secondary full ${styles.addMusic}`}
        disabled={!!adding}
        onClick={() => input.current?.click()}
      >
        <Music size={15} aria-hidden="true" />
        {adding === "music"
          ? "Reading your music…"
          : missing
            ? "Choose the file again"
            : tracks.length
              ? "Add another track"
              : "Add music"}
      </button>
      {adding === "music" && <PreparingFile {...{ preparation, cancel }} />}
      {track ? (
        <>
          <Slider
            label="Music volume"
            value={project.musicVolume ?? SOUND_DEFAULTS.musicVolume}
            min={0}
            max={100}
            onChange={(musicVolume) => update({ musicVolume })}
          />
          <Slider
            label="Quieter while somebody speaks"
            value={project.musicDucking ?? SOUND_DEFAULTS.musicDucking}
            min={0}
            max={100}
            disabled={!knowsSpeech(project)}
            onChange={(musicDucking) => update({ musicDucking })}
          />
          <Slider
            label="Start the music at"
            value={Math.min(musicStart, length)}
            min={0}
            max={Math.max(1, Math.floor(length))}
            text={formatTime(musicStart)}
            onChange={(musicStart) => update({ musicStart })}
          />
          <p className="hint">
            {repeats
              ? "This track is shorter than the clip, so it repeats."
              : "The music fades away at the end of the clip."}
          </p>
        </>
      ) : (
        <p className="hint">
          Nearly any sound file, up to 10 minutes. It stays on this device. Only
          use music that you may publish.
        </p>
      )}
    </>
  );
}
