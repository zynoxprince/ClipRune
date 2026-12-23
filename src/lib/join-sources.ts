import type {
  AudioCodec,
  Input,
  InputVideoTrack,
  Output,
  VideoCodec,
} from "mediabunny";
import type { AudioReader } from "./audio-reader";
import { createBlobFile } from "./blob-file";
import { createWindowedAudioPump } from "./export-audio-pump";
import { fastStart } from "./fast-start";
import {
  copied,
  encoded,
  encodingOf,
  isWebM,
  unreadable,
  type Bunny,
  type Film,
  type Pictures,
} from "./join-pictures";
import { canCopy, frameFor, usualEncoding, type JoinFacts } from "./join-plan";
import { joinSound } from "./join-sound";
import { MIX_RATE } from "./mix-audio";
import { NoAudioError } from "./no-audio-error";
import { openSound, type OpenedSound } from "./open-sound";
import { startsOf } from "./parts";
import type { SourceFile } from "./source-file";
import { supervised, type Job } from "./supervised";

type Size = Pick<SourceFile, "width" | "height">;
/** A video or a recording that becomes a part of something longer. */
export type Joining = { name: string } & Pick<
  SourceFile,
  "media" | "duration" | "width" | "height" | "audioOnly"
> & {
    /** All that is wanted of it, by its own time. */
    part?: { from: number; duration: number };
  };
const wantedOf = ({ part, duration }: Joining) => part ?? { from: 0, duration };

/** Nothing takes longer than this without any news, not even a big file. */
const SILENCE = 30_000;
const STEP_SECONDS = 0.5;
/** Better than what is exported later, so that nobody hears two losses. */
const SOUND_BITRATE = 256_000;
/** Enough of a video to see what an encoder makes of it. */
const TRY_SECONDS = 0.2;
/** Moving pictures and writing sound takes this much of the time for drawing. */
const EASY = 0.15;

const openInput = (bunny: Bunny, media: Blob) =>
  new bunny.Input({
    source: new bunny.BlobSource(media, { maxCacheSize: 8 * 1024 * 1024 }),
    // An uploaded file must never cause playlist URLs to be fetched.
    formats: bunny.ALL_FORMATS.filter((format) => format !== bunny.HLS),
  });

/** What has to be known about a video to join it with others. */
export async function lookInto(source: Joining): Promise<JoinFacts> {
  const { name, width, height } = source;
  const { from, duration } = wantedOf(source);
  if (source.audioOnly) return { duration, width, height };
  const bunny = await import("mediabunny");
  const input = openInput(bunny, source.media);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw unreadable(name);
    const film = { name, track, from, duration };
    const encoding = await encodingOf(bunny, film);
    return { duration, width, height, encoding };
  } finally {
    input.dispose();
  }
}

/**
 * Puts videos, or recordings without any, into one file, one after the other.
 * Everything happens on this device. Pictures are only encoded anew if they
 * were made in different ways.
 */
export async function joinSources(
  sources: readonly Joining[],
  {
    like,
    change,
    signal,
    onProgress,
  }: {
    /** The shape that the frame has to have, because somebody has seen it. */
    like?: Size;
    /**
     * Makes something else of their sound, which is at `MIX_RATE` and without
     * gaps from the first second to the last. Without any, there is none.
     */
    change?: (
      sound: AudioReader | undefined,
      seconds: number,
    ) => AudioReader | undefined;
    signal: AbortSignal;
    /** From 0 to 1. */
    onProgress: (share: number) => void;
  },
): Promise<Blob> {
  const bunny = await import("mediabunny");
  const tracks = new Map<Blob, InputVideoTrack>();
  const inputs: Input[] = [];
  const outputs: Output[] = [];
  const sounds = new Set<OpenedSound>();
  let pump: ReturnType<typeof createWindowedAudioPump> | undefined;

  async function join({ check, touch }: Job): Promise<Blob> {
    const wanted = sources.map(wantedOf);
    const starts = startsOf(wanted.map(({ duration }) => duration));
    const total = starts.at(-1)!;
    const films: Film[] = [];
    const facts: JoinFacts[] = [];
    const heard = new Map<Blob, AudioReader | undefined>();
    for (const [index, source] of sources.entries()) {
      const { name, media, width, height } = source;
      const { from, duration } = wanted[index];
      if (!heard.has(media)) heard.set(media, await soundOf(source));
      check();
      touch();
      if (source.audioOnly) continue;
      const film = {
        ...{ name, from, duration },
        track: await trackOf(name, media),
        start: starts[index],
      };
      const encoding = await encodingOf(bunny, film);
      check();
      films.push(film);
      facts.push({ width, height, duration, encoding });
    }

    /** Everything up to a moment is done, and so much of all the work. */
    let share = { done: 0, rest: 1 };
    const report = (part: number) => onProgress(share.done + part * share.rest);
    const pictures = await picturesOf(films, facts);
    check();
    const joined = joinSound(
      sources.map(({ media, duration: length }, index) => {
        const { from, duration } = wanted[index];
        const until = Math.min(length, from + duration);
        return { from, duration, until, sound: heard.get(media) };
      }),
    );
    const sound = change ? change(joined, total) : joined;
    return write(pictures, { seconds: total, sound, report });

    /** The pictures of all videos, if there are any. */
    async function picturesOf(films: Film[], facts: JoinFacts[]) {
      if (!films.length) return;
      if (canCopy(facts, like)) return copied(bunny, films);
      const frame = frameFor(facts, like);
      const pictures =
        (await adapted(films, facts, frame)) ??
        (await encoded(bunny, films, { frame, seconds: total, check }));
      if (!pictures)
        throw new Error(
          "These videos were made in different ways, and this browser cannot write new ones. Join them in a current version of Chrome, Edge, Firefox or Safari.",
        );
      return pictures;
    }

    /**
     * Makes only those videos anew that are not like most of the others. That
     * works if this browser has written those as well: its encoder does the same
     * again. A short try tells.
     */
    async function adapted(films: Film[], facts: JoinFacts[], frame: Size) {
      const usual = usualEncoding(facts, frame);
      if (!usual) return;
      const others = films.filter((_, i) => facts[i].encoding !== usual);
      const stays = films.find((film) => !others.includes(film))!;
      const codec = await stays.track.getCodec();
      check();
      if (!codec) return;
      const [first] = others;
      const seconds = Math.min(TRY_SECONDS, first.duration);
      const tried = await encodedApart([{ ...first, duration: seconds }], {
        ...{ frame, codec, usual },
        // Nobody has to know about this.
        report: () => {},
      });
      if (!tried) return;
      const work = others.reduce((sum, { duration }) => sum + duration, 0);
      const done = work / (work + EASY * total);
      share = { done: 0, rest: done };
      const made = await encodedApart(others, { frame, codec, usual, report });
      share = made ? { done, rest: 1 - done } : { done: 0, rest: 1 };
      return (
        made &&
        copied(
          bunny,
          films.map((film) => made[others.indexOf(film)] ?? film),
        )
      );
    }
    /** Videos in a file of their own, if they are encoded as they should be. */
    async function encodedApart(
      films: readonly Film[],
      {
        frame,
        codec,
        usual,
        report,
      }: {
        frame: Size;
        codec: VideoCodec;
        usual: string;
        report: (part: number) => void;
      },
    ): Promise<Film[] | undefined> {
      const starts = startsOf(films.map(({ duration }) => duration));
      const pictures = await encoded(
        bunny,
        films.map((film, index) => ({ ...film, start: starts[index] })),
        { frame, seconds: total, codecs: [codec], check },
      );
      check();
      if (!pictures) return;
      const seconds = starts.at(-1)!;
      const media = await write(pictures, { seconds, report });
      const track = await trackOf("", media);
      const made = films.map((film, index) => ({
        ...{ ...film, track },
        from: starts[index],
      }));
      for (const film of made)
        if ((await encodingOf(bunny, film)) !== usual) return;
      return made;
    }

    async function trackOf(name: string, media: Blob) {
      let track = tracks.get(media);
      if (!track) {
        const input = openInput(bunny, media);
        inputs.push(input);
        track = (await input.getPrimaryVideoTrack()) ?? undefined;
        check();
        if (!track) throw unreadable(name);
        tracks.set(media, track);
      }
      return track;
    }

    /** Writes pictures and sound into a file, up to its end. */
    async function write(
      pictures: Pictures | undefined,
      {
        seconds,
        sound,
        report,
      }: {
        seconds: number;
        sound?: AudioReader;
        report: (part: number) => void;
      },
    ): Promise<Blob> {
      const asWebM = !!pictures && isWebM(pictures);
      const file = createBlobFile();
      const output = new bunny.Output({
        format: asWebM
          ? new bunny.WebMOutputFormat()
          : // The index moves to the front afterwards, without copying the rest.
            new bunny.Mp4OutputFormat({ fastStart: false }),
        target: new bunny.StreamTarget(file.stream(), { chunked: true }),
      });
      outputs.push(output);
      pictures?.addTo(output);
      if (sound) pump = await pumpInto(output, sound, seconds, asWebM);
      const pumping = sound && pump;
      try {
        await output.start();
        // Side by side, half a second at a time, as players like to read them.
        for (let until = 0; until < seconds;) {
          until = Math.min(seconds, until + STEP_SECONDS);
          await Promise.all([
            pictures?.advanceUntil(until),
            pumping?.advanceUntil(until),
          ]);
          check();
          touch();
          report(until / seconds);
        }
        await pumping?.finish();
        check();
        await output.finalize();
      } finally {
        await pictures?.close();
      }
      check();
      const written = file.finish(asWebM ? "video/webm" : "video/mp4");
      return asWebM ? written : fastStart(written);
    }

    async function pumpInto(
      output: Output,
      sound: AudioReader,
      seconds: number,
      asWebM: boolean,
    ) {
      const { numberOfChannels } = sound.metadata;
      const track = new bunny.AudioSampleSource({
        codec: await soundCodec(bunny, numberOfChannels, asWebM),
        quality: new bunny.Quality({ bitrate: SOUND_BITRATE }),
      });
      check();
      output.addAudioTrack(track);
      return createWindowedAudioPump({
        source: sound,
        startTime: 0,
        endTime: seconds,
        signal,
        makeSample({ planes, numberOfFrames }, timestamp) {
          const data = new Float32Array(numberOfFrames * numberOfChannels);
          for (const [channel, plane] of planes.entries())
            data.set(plane, channel * numberOfFrames);
          return new bunny.AudioSample({
            data,
            format: "f32-planar",
            sampleRate: MIX_RATE,
            numberOfChannels,
            timestamp,
          });
        },
        addSample: (sample) => track.add(sample),
        onActivity: touch,
      });
    }

    /**
     * The sound of a file, or nothing if it has none. It can be read as often as
     * somebody wants, although each opened one can be read only once.
     */
    async function soundOf(source: Joining): Promise<AudioReader | undefined> {
      const first = await openedSound(source, signal);
      if (!first) return;
      sounds.add(first);
      let unused: OpenedSound | undefined = first;
      return {
        metadata: first.reader.metadata,
        async decode(consume, options) {
          const sound = unused ?? (await openedSound(source, signal));
          unused = undefined;
          if (!sound) throw unreadable(source.name);
          sounds.add(sound);
          try {
            return await sound.reader.decode(consume, options);
          } finally {
            sounds.delete(sound);
            sound.dispose();
          }
        },
      };
    }
  }

  return supervised(join, {
    signal,
    silence: SILENCE,
    stuck: () =>
      new Error(
        "The browser stopped in the middle of these videos. Try again, or import one of them alone.",
      ),
    release() {
      for (const input of inputs) if (!input.disposed) input.dispose();
      for (const sound of sounds) sound.dispose();
      pump?.cancel();
      for (const output of outputs)
        if (!["finalized", "finalizing"].includes(output.state))
          void output.cancel().catch(() => {});
    },
  });
}

async function openedSound(
  { name, media, duration }: Joining,
  signal: AbortSignal,
): Promise<OpenedSound | undefined> {
  try {
    return await openSound(media, { duration, signal });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof NoAudioError) return;
    throw unreadable(name, error);
  }
}
async function soundCodec(
  { canEncodeAudio, Quality }: Bunny,
  numberOfChannels: number,
  asWebM: boolean,
): Promise<AudioCodec> {
  const quality = new Quality({ bitrate: SOUND_BITRATE });
  const options = { sampleRate: MIX_RATE, numberOfChannels, quality };
  for (const codec of asWebM ? (["opus"] as const) : (["aac", "opus"] as const))
    if (await canEncodeAudio(codec, options)) return codec;
  throw new Error(
    "This browser cannot write the sound of a video. Join them in a current version of Chrome, Edge, Firefox or Safari.",
  );
}
