import { loadArtwork } from "./artwork";
import { followBrollImages } from "./broll-store";
import { loadFonts, neededFonts } from "./caption-fonts";
import { exportSize } from "./export-settings";
import { loadLogo } from "./logo";
import { waitForMediaEvent } from "./media-wait";
import { drawFrame } from "./render";
import { standing } from "./text-render";
import type { Clip, Project } from "./types";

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
      ...clip,
      headline: title ? clip.headline?.trim() || clip.title : undefined,
      // A good picture may be just outside of the clip, or in something cut.
      start: Math.min(clip.start, time),
      end: Math.max(clip.end, time),
      cuts: undefined,
      texts: standing(clip.texts),
    },
  };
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
  await Promise.all([loadLogo(project.logo), loadArtwork(project)]);
  const canvas = document.createElement("canvas");
  const { width, height } = exportSize(project.aspect, 1080);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  const pictures = followBrollImages(project.id);
  try {
    await pictures.at(styled.broll ?? [], time);
    // On its way to another moment, a video has no picture to show.
    if (video?.seeking)
      await waitForMediaEvent(
        video,
        "seeked",
        new AbortController().signal,
        10_000,
        () => undefined,
      );
    // A video that plays has moved on in the meantime.
    const now = video?.currentTime ?? time;
    const cover = coverOf(project, clip, now, text);
    drawFrame(context, video, cover.project, now, width, height, cover.clip);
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
