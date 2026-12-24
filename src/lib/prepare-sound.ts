import { wantsPauses } from "./bleep-times";
import { needsLoudness, soundMix } from "./sound-mix";
import type { StagedMix } from "./sound-stage";
import type { Clip, Project } from "./types";
import { lacksLevels } from "./wave-settings";

/** The project with everything known about its sound that this clip needs. */
export async function hearSound(
  project: Project,
  clip: Clip,
  source: Blob | undefined,
  signal: AbortSignal,
  onStage?: (stage: string) => void,
): Promise<Project> {
  const { evenLoudness, waveform, duration } = project;
  const wave = lacksLevels(project);
  // Music needs to know the voice's level as well, but can do without.
  const level = wave || (!waveform?.loudness && needsLoudness(project, clip));
  if (!source || !(level || wantsPauses(project, clip))) return project;
  onStage?.(
    project.audioOnly
      ? "Listening to this recording"
      : level
        ? "Listening to how loud this video is"
        : "Listening for pauses in this video",
  );
  const [{ listen }, { NoAudioError }] = await Promise.all([
    import("./listen"),
    import("./no-audio-error"),
  ]);
  const heard = await listen(source, { duration, signal }).catch(
    (error: unknown) => {
      // There is nothing to measure or to see in a video without sound.
      if (error instanceof NoAudioError) return null;
    },
  );
  signal.throwIfAborted();
  if (heard === null) return project;
  if (evenLoudness && !heard?.loudness)
    throw new Error(
      "The loudness of this video could not be measured. Turn off “Even out loudness” under Sound to export it as recorded.",
    );
  if (wave && !heard?.levels)
    throw new Error(
      "This sound could not be measured, so its wave cannot move. Turn off “Sound wave” under Effects to export without it.",
    );
  return heard ? { ...project, waveform: heard } : project;
}
/** How the finished clip has to sound, with all that takes loaded. */
export async function prepareSound(
  project: Project,
  clip: Clip,
  source: Blob | undefined,
  signal: AbortSignal,
  onStage?: (stage: string) => void,
): Promise<StagedMix | undefined> {
  const mix = soundMix(project, clip);
  if (!mix) return undefined;
  const sound: StagedMix = { mix };
  if (mix.noise && source) {
    const { noiseOfClip } = await import("./clip-noise");
    const { duration } = project;
    sound.noise = await noiseOfClip(source, clip, { duration, signal });
  }
  if (mix.music) {
    onStage?.("Loading your music");
    const { loadMusic } = await import("./music-store");
    sound.music = await loadMusic(mix.music.choice);
    signal.throwIfAborted();
  }
  if (mix.sounds) {
    const { loadSounds } = await import("./sound-library");
    const source = { projectId: project.id, signal };
    sound.sounds = await loadSounds(mix.sounds.list, source);
    signal.throwIfAborted();
  }
  return sound;
}
