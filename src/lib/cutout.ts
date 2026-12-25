import { missingTool } from "./connection";
import type { Size } from "./cutout-mask";
import type { Area } from "./cutout-people";
import type {
  Cutout,
  CutoutAnswer,
  CutoutRequest,
  CutoutWishes,
} from "./cutout-protocol";
import { createWatchdog } from "./watchdog";

const WHOLE: Area = { x: 0, y: 0, width: 1, height: 1 };

/**
 * The longest side of pictures in which people are looked for, in points. Their
 * outlines are hardly any better in bigger ones, not even at full HD.
 */
const LONGEST = 960;
const LOAD_TIMEOUT_MS = 60_000;
const PICTURE_TIMEOUT_MS = 20_000;

export type Cutter = ReturnType<typeof openCutter>;

/** Cuts people out of pictures, in a worker of its own until it is closed. */
export function openCutter() {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined")
    throw new Error(
      "This browser cannot tell people from what is behind them. Try a current one.",
    );
  const worker = new Worker(new URL("../workers/cutout.ts", import.meta.url), {
    type: "module",
    name: "cliprune-cutout",
  });
  type Waiting = {
    area: Area;
    resolve: (cutout: Cutout) => void;
    reject: (reason: unknown) => void;
  };
  const waiting = new Map<number, Waiting>();
  const ready = Promise.withResolvers<void>();
  // Not everybody waits for it, and those who ask for a cutout hear the same.
  ready.promise.catch(() => {});
  let isReady = false;
  let count = 0;
  let end: { reason: unknown } | undefined;
  let small: OffscreenCanvas | undefined;

  function close(reason: unknown = new DOMException("Closed", "AbortError")) {
    if (end) return;
    end = { reason };
    watchdog.stop();
    worker.terminate();
    ready.reject(reason);
    for (const { reject } of waiting.values()) reject(reason);
    waiting.clear();
  }
  const watchdog = createWatchdog(() =>
    close(
      new Error(
        isReady
          ? "Telling people from what is behind them takes too long here. Try again."
          : missingTool("What finds people in a picture"),
      ),
    ),
  );
  const watch = () => {
    if (!isReady) return;
    if (waiting.size) watchdog.expect(PICTURE_TIMEOUT_MS);
    else watchdog.stop();
  };
  watchdog.expect(LOAD_TIMEOUT_MS);
  worker.onerror = () =>
    close(new Error(missingTool("What finds people in a picture")));
  worker.onmessage = ({ data }: MessageEvent<CutoutAnswer>) => {
    if (data.type === "failed") return close(new Error(data.message));
    if (data.type === "ready") {
      isReady = true;
      ready.resolve();
      return watch();
    }
    const { id, people, mask, behind, rim } = data;
    const asked = waiting.get(id);
    waiting.delete(id);
    watch();
    asked?.resolve({ people, mask, behind, rim, area: asked.area });
  };

  /** What it looks at, which is a small copy that nobody else needs. */
  function copyOf(source: CanvasImageSource, size: Size, area: Area) {
    const [width, height] = [
      size.width * area.width,
      size.height * area.height,
    ];
    const scale = Math.min(1, LONGEST / Math.max(width, height));
    const [wide, high] = [width, height].map((side) =>
      Math.max(1, Math.round(side * scale)),
    );
    if (small?.width !== wide || small.height !== high)
      small = new OffscreenCanvas(wide, high);
    const context = small.getContext("2d");
    if (!context) throw new Error("This browser could not read the picture.");
    context.imageSmoothingQuality = "medium";
    context.drawImage(
      source,
      size.width * area.x,
      size.height * area.y,
      ...([width, height, 0, 0, wide, high] as const),
    );
    return small.transferToImageBitmap();
  }

  return {
    /** Everything that it needs is there, or cannot come. */
    ready: ready.promise,
    /** Whoever asks has to close the cutout, once nobody sees it anymore. */
    async cut(
      source: CanvasImageSource,
      size: Size,
      {
        area = WHOLE,
        isNew = false,
        ...wishes
      }: CutoutWishes & {
        /** People are only looked for in this part, in shares. */
        area?: Area;
        /** The picture before has nothing to do with this one. */
        isNew?: boolean;
      } = {},
    ): Promise<Cutout> {
      if (end) throw end.reason;
      const id = count++;
      const picture = copyOf(source, size, area);
      const { promise, resolve, reject } = Promise.withResolvers<Cutout>();
      waiting.set(id, { area, resolve, reject });
      worker.postMessage(
        { id, picture, isNew, ...wishes } satisfies CutoutRequest,
        [picture],
      );
      watch();
      return promise;
    },
    /** Nobody waits for anything anymore. */
    close: () => close(),
  };
}
