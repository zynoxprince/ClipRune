import { projectForClip } from "./appearance";
import { hiddenTimes } from "./bleep-times";
import { keptRanges, outputDuration, type ClipRange } from "./cuts";
import { saidWithin } from "./excerpts";
import type { Range as Stretch } from "./moves";
import {
  besideVolume,
  inSourceOf,
  overdubFor,
  ownGains,
  type Overdub,
  type VoiceOver,
} from "./overdub";
import { partRanges, plainFileName, talkedOverFileName } from "./parts";
import { shared } from "./said";
import { GAIN_STEP, withoutBreaks, type Gains, type Range } from "./sound-mix";
import { revise, type Clip, type Project } from "./types";
import { heardPieces, talkTimes } from "./voice-takes";
import type { Waveform } from "./waveform";

/** With less of it than this, nobody follows what was said before. */
const FOLLOWED = 0.5;
/** Speech models want to hear a moment of silence before a voice begins. */
const AROUND = 0.2;

/** When a voice is heard, and what of the video leaves for it. */
function changesIn(clip: ClipRange, { takes, ...room }: VoiceOver) {
  const duration = outputDuration(clip);
  const talk = talkTimes(heardPieces(takes, duration));
  const voice = withoutBreaks(talk);
  return {
    voice: inSource(clip, voice),
    around: inSource(
      clip,
      voice.map(([start, end]) => [start - AROUND, end + AROUND]),
    ),
    gone: inSource(clip, unheard(ownGains(room, talk, duration))),
  };
}
/** Times are stored in whole milliseconds, with nothing of them missing. */
const TICKS = 1000;
const inSource = (clip: ClipRange, times: readonly Range[]): Stretch[] =>
  inSourceOf(clip, times).map(([start, end]) => ({
    start: Math.floor(start * TICKS + 1e-6) / TICKS,
    end: Math.ceil(end * TICKS - 1e-6) / TICKS,
  }));
/** When there is so little of a sound that nobody follows it anymore. */
function unheard(gains: Gains): Range[] {
  const times: [number, number][] = [];
  for (const [index, gain] of gains.entries()) {
    if (gain >= FOLLOWED) continue;
    const time = index * GAIN_STEP;
    const last = times[times.length - 1];
    if (last && gains[index - 1] < FOLLOWED) last[1] = time;
    else times.push([time, time]);
  }
  return times;
}

/** How many captions go, because nobody hears what they say any longer. */
export const captionsBehind = (
  { cues }: Pick<Project, "cues">,
  clip: ClipRange,
  voiceOver: VoiceOver,
): number => cues.filter(saidWithin(changesIn(clip, voiceOver).gone)).length;
/** The other clips in which the voice is heard as well. */
export function alsoIn(
  { clips }: Pick<Project, "clips">,
  clip: Clip,
  voiceOver: VoiceOver,
): Clip[] {
  const { voice } = changesIn(clip, voiceOver);
  return clips.filter(
    (other) =>
      other.id !== clip.id &&
      keptRanges(other).some(([start, end]) =>
        voice.some((range) => shared(range, { start, end })),
      ),
  );
}

/** What else changes with a voice, which nobody might expect. */
export function besidesVoice(
  project: Pick<Project, "cues" | "clips">,
  clip: Clip,
  voiceOver: VoiceOver,
): string {
  const captions = captionsBehind(project, clip, voiceOver);
  const others = alsoIn(project, clip, voiceOver);
  return [
    captions > 0 &&
      `What was said there can hardly be heard anymore, so ${captions === 1 ? "its caption goes" : `its ${captions} captions go`}.`,
    others.length > 0 &&
      `${others.length === 1 ? `“${others[0].title}” shows` : `${others.length} other clips show`} some of these moments, too, so your voice is heard there as well.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * A project in whose video somebody talks over a clip now. What nobody can
 * follow anymore has no captions either, and what is said instead waits for
 * new ones.
 */
export function talkedOver(
  project: Project,
  clip: Clip,
  voiceOver: VoiceOver,
): Project {
  const { voice, around, gone } = changesIn(clip, voiceOver);
  const isGone = saidWithin(gone);
  const staying = <T extends Stretch>(items: T[]): T[] =>
    items.some(isGone) ? items.filter((item) => !isGone(item)) : items;
  const { words, bleeps, parts, unwritten = [] } = project;
  const cues = staying(project.cues);
  const videos = partRanges(project);
  const { volume = 100 } = projectForClip(project, clip);
  return revise(project, {
    cues,
    ...(words && { words: orNone(staying(words)) }),
    ...(bleeps && { bleeps: orNone(staying(bleeps)) }),
    // Where nothing has captions, all of it waits for them anyway.
    unwritten: cues.length
      ? orNone(together([...unwritten, ...around]))
      : undefined,
    ...(parts && {
      parts: parts.map(({ speechless, ...part }, index) =>
        speechless && !voice.some((range) => shared(range, videos[index]))
          ? { ...part, speechless }
          : part,
      ),
    }),
    // It has to be heard again.
    waveform: undefined,
    // What makes it quieter is a part of the video now.
    ...(volume < 100 && {
      clips: project.clips.map((other) =>
        other.id === clip.id
          ? { ...other, appearance: { ...other.appearance, volume: 100 } }
          : other,
      ),
    }),
  });
}
const orNone = <T>(items: T[]): T[] | undefined =>
  items.length ? items : undefined;
/** The same with the file that has the voice in it, which nobody else has. */
export const overdubbed = (
  project: Project,
  clip: Clip,
  voiceOver: VoiceOver,
  media: Pick<Blob, "type" | "size">,
): Project => ({
  ...talkedOver(project, clip, voiceOver),
  fileName: talkedOverFileName(plainFileName(project), media),
  voiceOver: { bytes: media.size },
});
/** The same stretches in the order of the source, and as few as possible. */
function together(stretches: readonly Stretch[]): Stretch[] {
  const apart: Stretch[] = [];
  for (const { start, end } of stretches.toSorted(
    (a, b) => a.start - b.start,
  )) {
    const last = apart[apart.length - 1];
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else apart.push({ start, end });
  }
  return apart;
}

/** The same before it is in the video, for whoever listens to it. */
export function heardOver(
  project: Project,
  clip: Clip,
  voiceOver: VoiceOver,
): Project {
  const { waveform } = project;
  return {
    ...talkedOver(project, clip, voiceOver),
    waveform: waveform && {
      ...waveform,
      quiet: withoutTalk(waveform.quiet, changesIn(clip, voiceOver).voice),
    },
  };
}
/** Pauses are over where somebody talks. */
const withoutTalk = (
  quiet: Waveform["quiet"],
  voice: readonly Stretch[],
): Waveform["quiet"] =>
  voice.reduce(
    (left, talk) =>
      left?.flatMap(([start, end]) =>
        [
          [start, Math.min(end, talk.start)] as [number, number],
          [Math.max(start, talk.end), end] as [number, number],
        ].filter(([start, end]) => end > start),
      ),
    quiet,
  );

/** The voice for all of that, ready to become a part of the video. */
export function overdubOver(
  project: Project,
  clip: Clip,
  voiceOver: VoiceOver,
): Promise<Overdub> {
  const styled = projectForClip(project, clip);
  return overdubFor(clip, voiceOver, {
    levels: besideVolume(styled),
    hidden: hiddenTimes(styled, clip),
  });
}
