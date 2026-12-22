import { openDB } from "idb";
import { amplitude, measureLoudness } from "./loudness";
import { MIX_RATE, type LoadedMusic } from "./mix-audio";
import { PROJECT_LIMITS } from "./project-limits";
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
/** A track that is decoded: for the mixer, and for the preview's player. */
export type DecodedMusic = LoadedMusic & { id: string; buffer: AudioBuffer };

export const MUSIC_TYPES = "audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac";
const MAX_BYTES = 60 * 1024 * 1024;
/** Decoded music takes 23 MB per minute, and it has to be in memory at once. */
const MAX_SECONDS = 10 * 60;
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

export async function listTracks(): Promise<Track[]> {
  if (typeof indexedDB === "undefined") return [];
  const tracks = await withDatabase(
    (database) => database.getAll("tracks") as Promise<Track[]>,
  );
  return tracks.sort((a, b) => a.name.localeCompare(b.name));
}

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
    name:
      file.name
        .replace(/\.[^.]*$/, "")
        .trim()
        .slice(0, PROJECT_LIMITS.musicNameCharacters) || "Music",
    from: audible.from / buffer.sampleRate,
    to: audible.to / buffer.sampleRate,
    loudness: Math.round(loudness * 10) / 10,
    bytes: file.size,
    addedAt: Date.now(),
  };
  await withDatabase(async (database) => {
    const transaction = database.transaction(["tracks", "files"], "readwrite");
    await Promise.all([
      transaction.objectStore("tracks").put(track),
      transaction.objectStore("files").put(file, id),
      transaction.done,
    ]);
  });
  latest = { id, music: Promise.resolve(prepare(track, buffer)) };
  return track;
}

export async function removeTrack(id: string) {
  if (latest?.id === id) latest = undefined;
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
  const [track, file] = await withDatabase((database) =>
    Promise.all([
      database.get("tracks", id) as Promise<Track | undefined>,
      database.get("files", id) as Promise<Blob | undefined>,
    ]),
  );
  if (!track || !file) throw new MissingMusicError(name);
  return prepare(track, await decode(file));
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

async function decode(file: Blob): Promise<AudioBuffer> {
  try {
    // The context's own rate is what sound gets resampled to.
    return await new OfflineAudioContext(2, 1, MIX_RATE).decodeAudioData(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error(
      "This browser cannot read this file as music. Try an MP3, M4A or WAV file.",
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
