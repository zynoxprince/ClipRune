import { withOtherSound, type WritingOptions } from "./other-sound";
import { talkOver, type VoiceOver } from "./overdub";
import { overdubOver } from "./talked-over";
import type { Clip, Project } from "./types";

/** The source of a project in a new file, in which somebody talks over a clip. */
export async function overdubSource(
  project: Project,
  clip: Clip,
  voiceOver: VoiceOver,
  media: Blob,
  options: WritingOptions,
): Promise<Blob> {
  const overdub = await overdubOver(project, clip, voiceOver);
  options.signal.throwIfAborted();
  return withOtherSound(project, media, {
    ...{ ...options, what: "your voice" },
    prepare: async () => (sound) => talkOver(sound, overdub),
  });
}
