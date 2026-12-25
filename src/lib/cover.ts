import { loadArtwork } from "./artwork";
import {
  cutoutAt,
  loadBackground,
  needsCutouts,
  peopleArea,
} from "./behind-people";
import { activeBroll } from "./broll";
import type { Films } from "./broll-render";
import { findBrollFile, followBrollImages } from "./broll-store";
import { loadFonts, neededFonts } from "./caption-fonts";
import { clipIn, shownLanguage } from "./clip-languages";
import { filmTime } from "./cutaways";
import type { Cutout } from "./cutout-protocol";
import { exportSize } from "./export-settings";
import { loadLogo } from "./logo";
import { drawFrame } from "./render";
import { stillOf } from "./source-still";
import { standing } from "./text-render";
import type { Clip, Project } from "./types";
import { arrival } from "./video-moves";

/** What to write on a cover. */
export type CoverText = { title: boolean; captions: boolean };

/**
 * A moment of a clip as a picture that stands on its own: nothing on it moves
 * or fades, and its title is there wherever in the clip the moment is.
 */
export function coverOf(
  /** With the clip's own settings applied. */
  project: Project,
  clip: Clip,
  time: number,
  { title, captions }: CoverText,
): { project: Project; clip: Clip } {
  const written = clipIn(clip, shownLanguage(project));
  return {
    project: {
      ...project,
      cues: captions ? project.cues : [],
      // Cutaways fade in and out, but not on a picture of one moment.
      broll: project.broll
        ?.filter(({ start, end }) => time >= start && time < end)
        .map((item) => ({ ...item, start: time - 1, end: time + 1 })),
      headlineSeconds: 0,
      motion: "none",
      progressBar: "none",
    },
    clip: {
      ...written,
      headline: title ? written.headline?.trim() || clip.title : undefined,
      // A good picture may be just outside of the clip, or in something cut.
      start: Math.min(clip.start, time),
      end: Math.max(clip.end, time),
      cuts: undefined,
      texts: standing(written.texts),
    },
  };
}

/** Which moment of which video among the cutaways is seen, if any. */
export function filmAt(
  broll: Project["broll"],
  clip: Clip,
  time: number,
): { id: string; moment: number } | undefined {
  const item = activeBroll(broll, time);
  if (!item?.film) return;
  return { id: item.id, moment: filmTime(item, item.film, time, clip) };
}
/** Has the picture of such a moment ready to be drawn. */
export async function filmStill(
  projectId: string,
  { id, moment }: { id: string; moment: number },
  /** Of its longest side. */
  size: number,
  signal: AbortSignal,
): Promise<Films | undefined> {
  try {
    const file = await findBrollFile(projectId, id);
    const still = file && (await stillOf(file, moment, size, signal));
    if (still) return (item) => (item.id === id ? still : undefined);
  } catch {
    // Then it is seen as it begins, or not at all.
  }
}

/** The cover in full HD, drawn from what the video shows right now. */
export async function saveCover(
  /** Without one, the sample is drawn at `time`. */
  video: HTMLVideoElement | null,
  project: Project,
  clip: Clip,
  time: number,
  text: CoverText,
): Promise<Blob> {
  const { project: styled, clip: titled } = coverOf(project, clip, time, text);
  await loadFonts(neededFonts(styled, titled));
  await Promise.all([
    loadLogo(project.logo),
    loadArtwork(project),
    loadBackground(project),
  ]);
  const canvas = document.createElement("canvas");
  const { width, height } = exportSize(project.aspect, 1080);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  const pictures = followBrollImages(project.id);
  const { signal } = new AbortController();
  try {
    await pictures.at(styled.broll ?? [], time);
    const film = filmAt(project.broll, clip, time);
    const size = Math.max(width, height);
    const films = film && (await filmStill(project.id, film, size, signal));
    const people = needsCutouts(project, clip)
      ? await import("./one-cutout")
      : undefined;
    // On its way to another moment, a video has no picture to show.
    if (video) await arrival(video, signal);
    // A video that plays has moved on in the meantime.
    const now = video?.currentTime ?? time;
    const cover = coverOf(project, clip, now, text);
    const draw = (cut?: { picture: HTMLCanvasElement; cutout: Cutout }) =>
      drawFrame(
        context,
        cut?.picture ?? video,
        cover.project,
        now,
        width,
        height,
        cover.clip,
        { films, cutout: cut?.cutout },
      );
    const wishes = cutoutAt(cover.project, cover.clip, now);
    if (video && people && wishes)
      await people.withPeople(
        video,
        { area: peopleArea(project), ...wishes },
        draw,
      );
    else draw();
  } finally {
    pictures.release();
  }
  const image = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.92),
  );
  // Safari frees big canvases late, unless they are small.
  canvas.width = canvas.height = 1;
  if (!image) throw new Error("Your browser could not save this picture.");
  return image;
}
