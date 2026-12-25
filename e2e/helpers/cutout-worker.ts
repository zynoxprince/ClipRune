import type { Page } from "@playwright/test";
import type {
  CutoutAnswer,
  CutoutRequest,
} from "../../src/lib/cutout-protocol";

type Cutouts = {
  /** Nothing gets ready for now. */
  isHeld: boolean;
  /** Why nobody can be found. */
  problem?: string;
  /** Whoever waits to get ready. */
  waiting: (() => void)[];
  /** How many there have been, and how many of them are still open. */
  workers: { all: number; open: number };
};
type CutoutWindow = Window & { __cutouts: Cutouts };

/**
 * People are found by the page itself instead of a real worker: whatever is
 * blue in a picture is somebody, and nothing else is. What is behind them runs
 * together into a single color.
 */
export async function fakeCutoutWorkers(
  page: Page,
  given: Partial<Pick<Cutouts, "isHeld" | "problem">> = {},
) {
  await page.addInitScript((given) => {
    const state: Cutouts = {
      isHeld: false,
      waiting: [],
      workers: { all: 0, open: 0 },
      ...given,
    };
    (window as unknown as CutoutWindow).__cutouts = state;
    const paper = (width: number, height: number) =>
      new OffscreenCanvas(width, height).getContext("2d", {
        willReadFrequently: true,
      })!;
    const [columns, rows] = [16, 9];
    function cut({ id, picture, blur, rim }: CutoutRequest): CutoutAnswer {
      const { width, height } = picture;
      const seen = paper(width, height);
      seen.drawImage(picture, 0, 0);
      picture.close();
      const points = seen.getImageData(0, 0, width, height);
      const shares = new Array<number>(columns * rows).fill(0);
      const [people, room] = [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ];
      for (let y = 0, at = 0; y < height; y++)
        for (let x = 0; x < width; x++, at += 4) {
          const color = points.data.slice(at, at + 3);
          const isSomebody =
            color[2] > 128 && Math.max(color[0], color[1]) < 100;
          const sums = isSomebody ? people : room;
          for (const [part, light] of color.entries()) sums[part] += light;
          sums[3]++;
          if (isSomebody)
            shares[
              Math.floor((y / height) * rows) * columns +
                Math.floor((x / width) * columns)
            ] += (columns * rows) / (width * height);
          points.data.set([0, 0, 0, isSomebody ? 255 : 0], at);
        }
      seen.putImageData(points, 0, 0);
      const usual = ([r, g, b, count]: number[]) => {
        const one = paper(8, 8);
        one.fillStyle = `rgb(${[r, g, b].map((sum) => sum / Math.max(1, count)).join()})`;
        one.fillRect(0, 0, 8, 8);
        return one.canvas.transferToImageBitmap();
      };
      return {
        ...{ type: "cut", id, people: { columns, rows, shares } },
        mask: seen.canvas.transferToImageBitmap(),
        behind: blur ? usual(room) : undefined,
        rim: rim ? usual(people) : undefined,
      };
    }
    const NativeWorker = window.Worker;
    window.Worker = function (url: string | URL, options?: WorkerOptions) {
      if (options?.name !== "cliprune-cutout")
        return new NativeWorker(url, options);
      let isOpen = true;
      state.workers.all++;
      state.workers.open++;
      const worker = {
        onmessage: null as ((event: { data: CutoutAnswer }) => void) | null,
        onerror: null,
        postMessage: (request: CutoutRequest) => answer(() => cut(request)),
        terminate() {
          if (isOpen) state.workers.open--;
          isOpen = false;
        },
      };
      const ready = new Promise<void>((resolve) => {
        if (state.isHeld) state.waiting.push(resolve);
        else resolve();
      });
      const answer = (find: () => CutoutAnswer) =>
        void ready.then(() =>
          setTimeout(() => {
            if (!isOpen) return;
            const { problem } = state;
            const data: CutoutAnswer = problem
              ? { type: "failed", message: problem }
              : find();
            worker.onmessage?.({ data });
          }),
        );
      answer(() => ({ type: "ready" }));
      return worker;
    } as unknown as typeof Worker;
  }, given);
}

const change = (page: Page, changes: Partial<Cutouts>) =>
  page.evaluate((changes) => {
    const { __cutouts } = window as unknown as CutoutWindow;
    Object.assign(__cutouts, { problem: undefined, ...changes });
    if (__cutouts.isHeld) return;
    for (const goOn of __cutouts.waiting.splice(0)) goOn();
  }, changes);

/** Everybody who waits can look for people, and finds them. */
export const letCutoutsGo = (page: Page) => change(page, { isHeld: false });
/** Everybody who waits, or asks from now on, hears that this does not work. */
export const failCutouts = (page: Page, problem: string) =>
  change(page, { isHeld: false, problem });
/** How many workers there have been, and how many are still there. */
export const cutoutWorkers = (page: Page) =>
  page.evaluate(() => (window as unknown as CutoutWindow).__cutouts.workers);
