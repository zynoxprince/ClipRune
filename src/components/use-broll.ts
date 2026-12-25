"use client";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { generateBrollImage, planBroll } from "@/lib/broll";
import {
  followBrollImages,
  forgetBrollImage,
  getBrollThumb,
  loadBrollThumbs,
  pruneBrollImages,
  saveBrollImage,
} from "@/lib/broll-store";
import {
  cutawaysIn,
  cutawayWord,
  filmWith,
  newStay,
  placeCutaways,
  sortCutaways,
} from "@/lib/cutaways";
import { fileKind } from "@/lib/dropped-file";
import { readFilm } from "@/lib/film-file";
import { readCutaway } from "@/lib/picture-file";
import {
  getPicture,
  isMissing,
  onPictureChange,
  pictureVersion,
} from "@/lib/picture-registry";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import type { Converting } from "@/lib/source-file";
import {
  uid,
  type Broll,
  type BrollFilm,
  type Clip,
  type Project,
} from "@/lib/types";
import type { Settings } from "./settings";
import { usePreparing } from "./use-preparing";

export type BrollTools = ReturnType<typeof useBroll>;

const isFilm = (file: File) => fileKind(file) === "video";
/** Somebody's own picture or video as a file to keep. */
const readFile = async (
  file: File,
  converting: Converting,
): Promise<{ blob: Blob; film?: BrollFilm }> =>
  isFilm(file) ? readFilm(file, converting) : { blob: await readCutaway(file) };

/** Pictures and videos over the video: somebody's own, or made by a model. */
export function useBroll({
  project,
  projectRef,
  clip,
  time,
  settings,
  now,
  update,
  notify,
  onAdded,
}: {
  project: Project | null;
  projectRef: RefObject<Project | null>;
  clip?: Clip;
  time: number;
  settings: Settings;
  /** The exact playhead between updates of `time`. */
  now: () => number;
  update: (changes: Partial<Project>) => boolean;
  /** A label offers to take back what was just done. */
  notify: (message: string, undoLabel?: string) => void;
  /** Called with the first of some new pictures. */
  onAdded: (item: Broll) => void;
}) {
  const projectId = project?.id;
  usePicturesAt(projectId, project?.broll, time);
  useCleanPictures(projectRef, projectId);
  const version = useSyncExternalStore(
    onPictureChange,
    pictureVersion,
    () => 0,
  );
  const [reading, setReading] = useState(false);
  const { preparation, run, cancel: stopReading } = usePreparing();
  const [drawing, setDrawing] = useState("");
  /** The cutaway that is open for changes. */
  const [opened, setOpened] = useState<string>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [projectId]);

  /** The cutaways as they are now, if this project is still open. */
  const current = () =>
    projectRef.current?.id === projectId
      ? (projectRef.current?.broll ?? [])
      : undefined;

  /** Puts somebody's own files into the clip, from the playhead on. */
  async function add(files: readonly File[]) {
    if (!projectId || !files.length) return;
    if (reading) return notify("Your other files are still being added.");
    const given = files.map((file) => ({ film: isFilm(file) || undefined }));
    if (!clip)
      return notify(
        `Select a clip first, then add ${cutawayWord(given, 2)} to it.`,
      );
    const start = now();
    const taken = project?.broll ?? [];
    const free = PROJECT_LIMITS.broll - taken.length;
    if (free <= 0)
      return notify(
        `A project can hold up to ${PROJECT_LIMITS.broll} pictures and videos. Remove some before adding more.`,
      );
    const noRoom = `There is no room for another ${cutawayWord(given, 1)} in this clip.`;
    const room = placeCutaways(clip, taken, start, files.length).length;
    if (!room) return notify(noRoom);
    let problem = "";
    const added: Pick<Broll, "id" | "prompt" | "film">[] = [];
    setReading(true);
    // Whoever does not want to wait for one of them gets those before it.
    const isDone = await run(async ({ signal, converting }) => {
      for (const file of files.slice(0, Math.min(room, free))) {
        const id = uid();
        try {
          const { blob, film } = await readFile(file, converting(file));
          signal.throwIfAborted();
          await saveBrollImage(projectId, id, blob, film);
          added.push({ id, prompt: nameOf(file), ...(film && { film }) });
        } catch (error) {
          forgetBrollImage(id);
          signal.throwIfAborted();
          problem = explain(error);
        }
      }
      return true;
    });
    setReading(false);
    if (isDone) problem ||= noRoom;
    // Somebody may have gone on with their work in the meantime.
    const items = current();
    const target = projectRef.current?.clips.find(({ id }) => id === clip.id);
    if (!items || !target) return;
    const place = (stays?: number[]) =>
      placeCutaways(target, items, start, added.length, stays);
    let places = place(added.map(({ film }) => newStay(film)));
    // Less of each video is better than leaving some of them out.
    if (places.length < added.length) places = place();
    const placed = places.map((range, index): Broll => ({
      ...added[index],
      ...range,
      own: true,
    }));
    if (!placed.length) return problem ? notify(problem) : undefined;
    if (!update({ broll: sortCutaways([...items, ...placed]) })) return;
    onAdded(placed[0]);
    setOpened(placed[0].id);
    notify(
      placed.length < files.length
        ? `Added ${placed.length} of ${files.length} ${cutawayWord(given)}. ${problem}`.trim()
        : placed.length > 1
          ? `Added ${placed.length} ${cutawayWord(placed)}. Drag them on the timeline to move them.`
          : `Added your ${cutawayWord(placed)}. Drag it on the timeline to move it.`,
      "Take it out",
    );
  }

  /** Another file for a cutaway. Undo brings back the one before. */
  async function put(item: Broll, blob: Blob, changes: Partial<Broll> = {}) {
    if (!projectId) return;
    const id = isMissing(item.id) ? item.id : uid();
    let problem: unknown;
    try {
      await saveBrollImage(projectId, id, blob, changes.film);
    } catch (error) {
      // A picture that cannot be stored is still there to use for now.
      if (!getPicture(id)) throw error;
      problem = error;
    }
    const items = current();
    const same = id === item.id && !Object.keys(changes).length;
    if (!same && items?.some((other) => other.id === item.id)) {
      update({
        broll: items.map((other) =>
          other.id === item.id ? { ...other, ...changes, id } : other,
        ),
      });
      setOpened((opened) => (opened === item.id ? id : opened));
    }
    if (problem)
      throw new Error(
        `This ${cutawayWord([changes])} could not be stored, so it is only there until you close this tab. Free some space under Device storage.`,
      );
  }
  function remove(id: string) {
    const items = current() ?? [];
    const rest = items.filter((item) => item.id !== id);
    const gone = items.filter((item) => item.id === id);
    if (!update({ broll: sortCutaways(rest) })) return;
    setOpened(undefined);
    notify(`Removed the ${cutawayWord(gone, 1)}.`, "Bring it back");
  }
  async function replace(item: Broll, file: File) {
    if (reading) return;
    setReading(true);
    const prompt = nameOf(file);
    // Somebody has found the file that was missing on this device.
    const isBack = isMissing(item.id) && prompt === item.prompt;
    const { from, volume } = item.film ?? {};
    try {
      const read = await run(({ converting }) =>
        readFile(file, converting(file)),
      );
      if (!read) return;
      const { blob, film } = read;
      await put(item, blob, {
        prompt,
        own: true,
        film: film && filmWith(film, { volume, ...(isBack && { from }) }),
        // Another picture has another middle.
        ...(!isBack && { x: undefined, y: undefined }),
      });
    } catch (error) {
      notify(explain(error));
    } finally {
      setReading(false);
    }
  }

  /** One request at a time, which goes on while other tools are open. */
  async function draw(
    label: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) {
    if (controller.current) return;
    const own = new AbortController();
    controller.current = own;
    setDrawing(label);
    try {
      await work(own.signal);
    } catch (error) {
      if (!own.signal.aborted)
        notify(error instanceof Error ? error.message : "B-roll failed.");
    } finally {
      if (controller.current === own) controller.current = null;
      setDrawing("");
    }
  }
  async function paint(items: readonly Broll[], signal: AbortSignal) {
    for (const [index, item] of items.entries()) {
      signal.throwIfAborted();
      setDrawing(`Generating image ${index + 1} of ${items.length}…`);
      const picture = await generateBrollImage({
        prompt: item.prompt,
        key: settings.key,
        model: settings.imageModel,
        quality: settings.imageQuality,
        signal,
      });
      await put(item, picture);
    }
  }
  const generate = (items: readonly Broll[]) =>
    draw("Generating images…", (signal) => paint(items, signal));
  const plan = () =>
    clip &&
    draw("Planning moments…", async (signal) => {
      const found = await planBroll({
        cues: project?.cues ?? [],
        range: clip,
        key: settings.key,
        model: settings.model,
        signal,
      });
      const items = current();
      if (!items) return;
      // Another plan for this clip replaces the one before, but nothing else.
      const kept = items.filter(
        (item) => item.own || !cutawaysIn([item], clip).length,
      );
      const fresh = found.filter((item) => !cutawaysIn(kept, item).length);
      if (!fresh.length)
        return notify(
          "The AI found no moments that need a picture in this clip.",
        );
      if (!update({ broll: sortCutaways([...kept, ...fresh]) })) return;
      await paint(fresh, signal);
      notify(`Added ${fresh.length} B-roll cutaways.`);
    });

  return {
    /** Changes with every picture that has come or gone. */
    version,
    reading,
    /** Set while one of them takes longer, because it has to be converted. */
    preparation,
    stopReading,
    /** What an image model does at the moment, in words. */
    drawing,
    opened,
    open: setOpened,
    add,
    remove,
    replace,
    plan,
    generate,
    cancel: () => controller.current?.abort(),
  };
}

/** Has the pictures around the playhead ready to draw, and all as thumbnails. */
function usePicturesAt(
  projectId: string | undefined,
  broll: Broll[] | undefined,
  time: number,
) {
  const pictures = useRef<ReturnType<typeof followBrollImages>>(undefined);
  useEffect(() => {
    if (!projectId) return;
    const own = followBrollImages(projectId);
    pictures.current = own;
    return () => own.release();
  }, [projectId]);
  useEffect(() => {
    if (projectId) void pictures.current?.at(broll ?? [], time);
  }, [projectId, broll, time]);
  const wanted =
    broll && JSON.stringify(broll.map(({ id, film }) => ({ id, film })));
  useEffect(() => {
    if (!projectId || !wanted) return;
    const items: Pick<Broll, "id" | "film">[] = JSON.parse(wanted);
    const isNew = items.some(({ id }) => !getBrollThumb(id) && !isMissing(id));
    // Whoever looks for where a video begins sees many moments on the way.
    const timer = setTimeout(
      () => void loadBrollThumbs(projectId, items),
      isNew ? 0 : 300,
    );
    return () => clearTimeout(timer);
  }, [projectId, wanted]);
}

/** Forgets the pictures of cutaways that were removed for good. */
function useCleanPictures(
  projectRef: RefObject<Project | null>,
  projectId: string | undefined,
) {
  useEffect(() => {
    if (!projectId || !navigator.locks) return;
    const name = `cliprune-pictures-${projectId}`;
    const leave = new AbortController();
    const { signal } = leave;
    const left = new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => resolve()),
    );
    const used = () => projectRef.current?.broll ?? [];
    const opened = used();
    const clean = async () => {
      // What was removed can be brought back by undo, but only in tabs that
      // have the project open. Without any, its pictures can go.
      await navigator.locks.request(name, { ifAvailable: true }, (lock) =>
        lock ? pruneBrollImages(projectId, [...opened, ...used()]) : undefined,
      );
      await navigator.locks.request(
        name,
        { mode: "shared", signal },
        () => left,
      );
    };
    clean().catch(() => undefined);
    return () => leave.abort();
  }, [projectRef, projectId]);
}

const nameOf = (file: File) =>
  file.name
    .replace(/\.[^.]*$/, "")
    .trim()
    .slice(0, 100) || (isFilm(file) ? "Video" : "Picture");
const explain = (error: unknown) =>
  error instanceof DOMException && error.name === "QuotaExceededError"
    ? "There is not enough browser storage for this file. Free some under Device storage."
    : error instanceof Error
      ? error.message
      : "This file could not be added.";
