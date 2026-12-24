import type { Input } from "mediabunny";
import { activeBroll } from "./broll";
import type { Films } from "./broll-render";
import { findBrollFile } from "./broll-store";
import type { ClipRange } from "./cuts";
import { filmTime } from "./cutaways";
import { openFilm, type SourceFilm } from "./source-film";
import type { Broll } from "./types";

export type ExactFilms = {
  /**
   * What to wait for before a moment can be drawn. Has to be called once for
   * each of the moments, one after another.
   */
  at: (time: number) => Promise<void> | undefined;
  picture: Films;
  close: () => Promise<void>;
};

type Opened = {
  film: SourceFilm;
  /** What is seen of it, in seconds of its file. */
  moments: number[];
  /** How many of them have been asked for. */
  asked: number;
  read?: AsyncGenerator<HTMLCanvasElement, void>;
};

/**
 * The videos among the cutaways of a clip, picture by picture, for an export
 * that does not play anything. Those that are not on this device are left out.
 * Returns null where this browser cannot read one of the others like that.
 */
export async function openExactFilms({
  projectId,
  items,
  clip,
  times,
  signal,
}: {
  projectId: string;
  items: readonly Broll[];
  clip: ClipRange;
  /** Every moment of the source that is going to be drawn, in order. */
  times: readonly number[];
  signal: AbortSignal;
}): Promise<ExactFilms | null> {
  const wanted = new Map<Broll, number[]>();
  for (const time of times) {
    const item = activeBroll(items, time);
    if (!item?.film) continue;
    const moments = wanted.get(item) ?? [];
    moments.push(filmTime(item, item.film, time, clip));
    wanted.set(item, moments);
  }
  const inputs: Input[] = [];
  const opened = new Map<Broll, Opened>();
  let current: { item: Broll; canvas: HTMLCanvasElement } | undefined;
  const close = async () => {
    current = undefined;
    for (const input of inputs) input.dispose();
    await Promise.allSettled(
      [...opened.values()].map(({ read }) => read?.return()),
    );
  };
  const show = async (item: Broll, source: Opened) => {
    source.asked++;
    source.read ??= pictures(source);
    try {
      const { value: canvas } = await source.read.next();
      if (!canvas) throw new Error("There are fewer pictures than expected.");
      current = { item, canvas };
    } catch (cause) {
      signal.throwIfAborted();
      throw new Error(
        `The B-roll video “${item.prompt}” could not be read. Take it out of your clip, or export with compatibility recording.`,
        { cause },
      );
    }
  };
  try {
    const bunny = await import("mediabunny");
    for (const [item, moments] of wanted) {
      const file = await findBrollFile(projectId, item.id);
      signal.throwIfAborted();
      if (!file) continue;
      const input = new bunny.Input({
        source: new bunny.BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }),
        // A file must never cause playlist URLs to be fetched.
        formats: bunny.ALL_FORMATS.filter((format) => format !== bunny.HLS),
      });
      inputs.push(input);
      const track =
        (await input.canRead()) && (await input.getPrimaryVideoTrack());
      const film =
        track && (await openFilm(bunny, track, () => signal.throwIfAborted()));
      signal.throwIfAborted();
      if (!film) {
        await close();
        return null;
      }
      opened.set(item, { film, moments, asked: 0 });
    }
  } catch (error) {
    await close();
    throw error;
  }
  return {
    at(time) {
      const item = activeBroll(items, time);
      const last = current && opened.get(current.item);
      if (
        last &&
        current?.item !== item &&
        last.asked === last.moments.length
      ) {
        // Its last picture has been drawn, so its decoder can go.
        current = undefined;
        void last.read?.return();
      }
      const source = item && opened.get(item);
      return source && show(item, source);
    },
    picture: (item) => (current?.item === item ? current.canvas : undefined),
    close,
  };
}

/** The pictures of these moments. Each is there until the next one is. */
async function* pictures({
  film,
  moments,
}: Opened): AsyncGenerator<HTMLCanvasElement, void> {
  for (let from = 0, to = 0; from < moments.length; from = to) {
    // A video that starts over is read from its beginning again.
    do to++;
    while (to < moments.length && moments[to] >= moments[to - 1]);
    const run = film.at(moments.slice(from, to));
    try {
      for (let left = to - from; left > 0; left--) {
        const picture = await run.next();
        if (!picture) return;
        yield picture.canvas;
      }
    } finally {
      await run.close();
    }
  }
}
