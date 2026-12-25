import { cutoutAt, peopleArea } from "./behind-people";
import { openCutter } from "./cutout";
import { closeCutout, type Cutout, type CutoutWishes } from "./cutout-protocol";
import type { FilmPictures, SourcePicture } from "./source-film";
import type { Clip, Project } from "./types";

/** Whatever is further away than this shows something else, in seconds. */
const JUMP = 0.3;

/**
 * Finds the people in the pictures of a video, in each one while the one before
 * is still being used. Like every picture, they are there until the next one.
 */
export async function cutPictures(
  pictures: FilmPictures,
  times: readonly number[],
  {
    project,
    clip,
    signal,
  }: {
    project: Project;
    clip: Clip;
    /** Nobody needs them anymore. */
    signal: AbortSignal;
  },
): Promise<FilmPictures<{ cutout?: Cutout }>> {
  signal.throwIfAborted();
  type Cut = SourcePicture & { cutout?: Cutout };
  const area = peopleArea(project);
  const canvases = [0, 1].map(() => document.createElement("canvas"));
  let index = 0;
  /** The latest one that is ready, and what is known about it. */
  let last: { cut: Cut; wishes?: CutoutWishes } | undefined;
  /** When the picture began in which people were looked for last. */
  let looked = -Infinity;
  let given: Cut | undefined;
  let coming: Promise<Cut | undefined> | undefined;

  const cutter = openCutter();
  signal.addEventListener("abort", cutter.close, { once: true });
  await cutter.ready;

  async function prepare(): Promise<Cut | undefined> {
    const time = times[index++];
    const picture = await pictures.next();
    if (!picture) return;
    const wishes = cutoutAt(project, clip, time);
    // Most videos have fewer pictures than an export, so some come twice.
    if (last?.cut.began === picture.began && isEnough(last.wishes, wishes))
      return last.cut;
    // They share one canvas, and the one before is still needed.
    const canvas = canvases.find((canvas) => canvas !== last?.cut.canvas)!;
    const { width, height } = picture.canvas;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable.");
    context.drawImage(picture.canvas, 0, 0);
    const cut: Cut = { ...picture, canvas };
    if (wishes) {
      const isNew = Math.abs(picture.began - looked) > JUMP;
      looked = picture.began;
      cut.cutout = await cutter.cut(canvas, canvas, { area, isNew, ...wishes });
    }
    last = { cut, wishes };
    return cut;
  }
  const goOn = () => {
    coming = prepare();
    // Whoever asks for it hears of it, if anything goes wrong.
    coming.catch(() => {});
  };

  return {
    async next() {
      if (!coming) goOn();
      const before = given;
      given = await coming;
      if (before?.cutout && before.cutout !== given?.cutout)
        closeCutout(before.cutout);
      if (given) goOn();
      return given;
    },
    async close() {
      cutter.close();
      const rest = await coming?.catch(() => undefined);
      for (const cutout of new Set([given?.cutout, rest?.cutout]))
        if (cutout) closeCutout(cutout);
      // Safari frees big canvases late, unless they are small.
      for (const canvas of canvases) canvas.width = canvas.height = 1;
      await pictures.close();
    },
  };
}
/** Whether what is known about a picture is all that somebody needs. */
const isEnough = (known?: CutoutWishes, wishes?: CutoutWishes) =>
  !wishes ||
  (!!known && known.blur === wishes.blur && known.rim === wishes.rim);
