import { openCutter } from "./cutout";
import type { Area } from "./cutout-people";
import { closeCutout, type Cutout, type CutoutWishes } from "./cutout-protocol";

/**
 * Finds the people in what a video shows right now, for a picture that is only
 * drawn once.
 */
export async function withPeople(
  video: HTMLVideoElement,
  wishes: CutoutWishes & { area: Area },
  draw: (cut: { picture: HTMLCanvasElement; cutout: Cutout }) => void,
): Promise<void> {
  // The video could go on until they are found.
  const picture = document.createElement("canvas");
  picture.width = video.videoWidth;
  picture.height = video.videoHeight;
  const context = picture.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  context.drawImage(video, 0, 0);
  const cutter = openCutter();
  try {
    const cutout = await cutter.cut(picture, picture, wishes);
    draw({ picture, cutout });
    closeCutout(cutout);
  } finally {
    cutter.close();
    // Safari frees big canvases late, unless they are small.
    picture.width = picture.height = 1;
  }
}
