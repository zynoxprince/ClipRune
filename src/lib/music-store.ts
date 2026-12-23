import { openDB } from "idb";
import { amplitude, measureLoudness } from "./loudness";
import { MIX_RATE, type LoadedMusic, type LoadedSound } from "./mix-audio";
import { PROJECT_LIMITS } from "./project-limits";
import { evenGain } from "./sound-level";
import { TARGET_LOUDNESS } from "./sound-mix";
import { uid, type MusicChoice } from "./types";

/** Music somebody added on this device, to use in any project. */
export type Track = {
  id: string;
  name: string;
  /** The audible part of the file, in seconds. */
  from: number;
  to: number;
  /** How loud it is as a whole, in LUFS. */
  loudness: number;
  bytes: number;
  addedAt: number;
};
/** A short file that somebody added, to put at moments of any clip. */
export type OwnSound = Omit<Track, "loudness"> & {
  kind: "sound";
  /** Makes it as loud as those that ClipRune has. */
  gain: number;
};
/** A track that is decoded: for the mixer, and for the preview's player. */
export type DecodedMusic = LoadedMusic & { id: string; buffer: AudioBuffer };

const MAX_BYTES = 60 * 1024 * 1024;
/** Decoded music takes 23 MB per minute, and it has to be in memory at once. */
const MAX_SECONDS = 10 * 60;
/** A longer sound is rather music. */
const MAX_SOUND_SECONDS = 30;
/** Quieter than this at the start or the end of a file is silence. */
const AUDIBLE = amplitude(-50);

export class MissingMusicError extends Error {
  constructor(name: string) {
    super(
      `“${name}” is not on this device. Add the file again under Sound, or choose no music.`,
    );
    this.name = "MissingMusicError";
  }
}

export class MissingSoundError extends Error {
  constructor(name: string) {
    super(
      `The sound “${name}” is not on this device. Add its file again under Sound, or take it out of the clip.`,
    );
    this.name = "MissingSoundError";
  }
}

// Tracks belong to the person and not to a project, so they have a database of
// their own. A project only knows the id and the name of what it uses.
const db = () =>
  openDB("cliprune-music", 1, {
    upgrade(database) {
      database.createObjectStore("tracks", { keyPath: "id" });
      database.createObjectStore("files");
    },
  });
async function withDatabase<T>(
  work: (database: Awaited<ReturnType<typeof db>>) => Promise<T>,
): Promise<T> {
  const database = await db();
  try {
    return await work(database);
  } finally {
    database.close();
  }
}

/** Everything that somebody added, by name. */
async function listFiles(): Promise<(Track | OwnSound)[]> {
  if (typeof indexedDB === "undefined") return [];
  const files = await withDatabase(
    (database) => database.getAll("tracks") as Promise<(Track | OwnSound)[]>,
  );
  return files.sort((a, b) => a.name.localeCompare(b.name));
}
const isSound = (file: Track | OwnSound): file is OwnSound => "kind" in file;
export const listTracks = async (): Promise<Track[]> =>
  (await listFiles()).filter((file): file is Track => !isSound(file));
export const listOwnSounds = async (): Promise<OwnSound[]> =>
  (await listFiles()).filter(isSound);

/** Under the id of a missing track, clips that use it find it again. */
export async function addTrack(file: File, id = uid()): Promise<Track> {
  if (file.size > MAX_BYTES)
    throw new Error("Choose a music file of up to 60 MB.");
  if ((await readDuration(file)) > MAX_SECONDS)
    throw new Error("Choose music of up to 10 minutes.");
  const buffer = await decode(file);
  const channels = channelsOf(buffer);
  const loudness = measureLoudness(channels, buffer.sampleRate);
  const audible = audiblePart(channels);
  if (loudness === undefined || !audible)
    throw new Error("This file is silent. Choose another one.");
  const track: Track = {
    id,
    name: nameOf(file) || "Music",
    from: audible.from / buffer.sampleRate,
    to: audible.to / buffer.sampleRate,
    loudness: Math.round(loudness * 10) / 10,
    bytes: file.size,
    addedAt: Date.now(),
  };
  await store(track, file);
  latest = { id, music: Promise.resolve(prepare(track, buffer)) };
  return track;
}
const nameOf = ({ name }: File) =>
  name
    .replace(/\.[^.]*$/, "")
    .trim()
    .slice(0, PROJECT_LIMITS.musicNameCharacters);
const store = (entry: Track | OwnSound, file: File) =>
  withDatabase(async (database) => {
    const transaction = database.transaction(["tracks", "files"], "readwrite");
    await Promise.all([
      transaction.objectStore("tracks").put(entry),
      transaction.objectStore("files").put(file, entry.id),
      transaction.done,
    ]);
  });

/** Under the id of a missing sound, clips that use it find it again. */
export async function addOwnSound(file: File, id = uid()): Promise<OwnSound> {
  if (file.size > MAX_BYTES || (await readDuration(file)) > MAX_SOUND_SECONDS)
    throw new Error(
      "Choose a sound of up to 30 seconds. Add longer ones as music.",
    );
  const buffer = await decode(file, "a sound");
  const channels = channelsOf(buffer);
  const audible = audiblePart(channels);
  if (!audible) throw new Error("This file is silent. Choose another one.");
  const { from, to } = audible;
  const sound: OwnSound = {
    kind: "sound",
    id,
    name: nameOf(file) || "Sound",
    from: from / buffer.sampleRate,
    to: to / buffer.sampleRate,
    gain: evenGain(channels.map((channel) => channel.subarray(from, to))),
    bytes: file.size,
    addedAt: Date.now(),
  };
  await store(sound, file);
  ownSounds.set(id, Promise.resolve(cut(sound, buffer)));
  return sound;
}

/** Takes away a track, or a sound. */
export async function removeTrack(id: string) {
  if (latest?.id === id) latest = undefined;
  ownSounds.delete(id);
  await withDatabase(async (database) => {
    const transaction = database.transaction(["tracks", "files"], "readwrite");
    await Promise.all([
      transaction.objectStore("tracks").delete(id),
      transaction.objectStore("files").delete(id),
      transaction.done,
    ]);
  });
}

/** Only the track in use stays decoded; it can take a lot of memory. */
let latest: { id: string; music: Promise<DecodedMusic> } | undefined;

export function loadMusic({ id, name }: MusicChoice): Promise<DecodedMusic> {
  if (latest?.id === id) return latest.music;
  const music = readTrack(id, name);
  latest = { id, music };
  // A failure may be over by the next time somebody asks.
  music.catch(() => {
    if (latest?.music === music) latest = undefined;
  });
  return music;
}

async function readTrack(id: string, name: string): Promise<DecodedMusic> {
  const [track, file] = await readFiles<Track>(id);
  if (!track || !file) throw new MissingMusicError(name);
  return prepare(track, await decode(file));
}
const readFiles = <T>(id: string) =>
  withDatabase((database) =>
    Promise.all([
      database.get("tracks", id) as Promise<T | undefined>,
      database.get("files", id) as Promise<Blob | undefined>,
    ]),
  );

/** Sounds are short, so all that somebody uses stay decoded. */
const ownSounds = new Map<string, Promise<LoadedSound>>();

export function loadOwnSound(choice: MusicChoice): Promise<LoadedSound> {
  const { id, name } = choice;
  let sound = ownSounds.get(id);
  if (!sound) {
    sound = readFiles<OwnSound>(id).then(async ([entry, file]) => {
      if (!entry || !file) throw new MissingSoundError(name);
      return cut(entry, await decode(file));
    });
    ownSounds.set(id, sound);
    sound.catch(() => ownSounds.delete(id));
  }
  return sound;
}
/** Its audible part, which begins at the moment that it is for. */
function cut(sound: OwnSound, buffer: AudioBuffer): LoadedSound {
  const [from, to] = [sound.from, sound.to].map((seconds) =>
    Math.round(seconds * buffer.sampleRate),
  );
  return {
    lead: 0,
    planes: channelsOf(buffer).map((channel) =>
      channel.slice(from, to).map((value) => value * sound.gain),
    ),
  };
}

function prepare(track: Track, buffer: AudioBuffer): DecodedMusic {
  const frame = (seconds: number) =>
    Math.min(buffer.length, Math.round(seconds * buffer.sampleRate));
  return {
    id: track.id,
    buffer,
    planes: channelsOf(buffer),
    from: frame(track.from),
    to: frame(track.to),
    gain: amplitude(TARGET_LOUDNESS - track.loudness),
  };
}

const channelsOf = (buffer: AudioBuffer) =>
  Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, index) =>
    buffer.getChannelData(index),
  );

async function decode(file: Blob, as = "music"): Promise<AudioBuffer> {
  try {
    // The context's own rate is what sound gets resampled to.
    return await new OfflineAudioContext(2, 1, MIX_RATE).decodeAudioData(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error(
      `This browser cannot read this file as ${as}. Try an MP3, M4A or WAV file.`,
    );
  }
}

/** The length of a file without decoding it; 0 if the browser cannot tell. */
function readDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(file);
    const finish = () => {
      clearTimeout(timer);
      const seconds = audio.duration;
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) ? seconds : 0);
    };
    const timer = setTimeout(finish, 5000);
    audio.preload = "metadata";
    audio.onloadedmetadata = finish;
    audio.onerror = finish;
    audio.src = url;
  });
}

/** Where sound begins and ends, in frames. */
function audiblePart(channels: readonly Float32Array[]) {
  const length = channels[0].length;
  const audible = (at: number) =>
    channels.some((channel) => Math.abs(channel[at]) > AUDIBLE);
  let from = 0;
  while (from < length && !audible(from)) from++;
  let to = length;
  while (to > from && !audible(to - 1)) to--;
  return to > from ? { from, to } : undefined;
}
