import { activeBroll } from "./broll";
import type { Films } from "./broll-render";
import { findBrollFile } from "./broll-store";
import { speedOf, type ClipRange } from "./cuts";
import { filmTime } from "./cutaways";
import { pictureVersion } from "./picture-registry";
import type { Broll } from "./types";
import { goesFurther, isLate, itsPicture, moveTo, sendTo } from "./video-moves";

/** The one that is seen and the next one. Phones play only a few at once. */
const OPEN = 2;
/** A video is opened when it is this close, in seconds of the source. */
const SOON = 10;
/** Getting going takes a video about as long as this, in seconds. */
const RUN_UP = 0.04;
/** Nobody notices this for a moment, in seconds. */
const LATE = 0.05;
/** More than this is too much to catch up with. */
const LOST = 0.4;
/** For each second that it is late, a video plays so much faster, */
const CATCH_UP = 3;
/** but never more than that, */
const HURRY = 0.25;
/** and in steps of this, instead of another speed for each picture. */
const STEP = 0.05;
/** After so many milliseconds, any picture is better than the one before. */
const PATIENCE = 500;
/** Whoever waits for a picture does not wait longer than this. */
const LONGEST_WAIT = 10_000;
/** Enough for the moment in which a video jumps. */
const STILL_SIDE = 1920;

/** What is about to be drawn, in a preview or while a clip is recorded. */
export type FilmMoment = {
  items: readonly Broll[];
  clip?: ClipRange;
  time: number;
  /** How fast the finished clip goes by. Zero is a picture that rests. */
  speed: number;
};
type Film = {
  video: HTMLVideoElement;
  /** Where it rests, or is on its way to. */
  target?: number;
  /** What it has shown last, to be seen while it jumps. */
  still?: HTMLCanvasElement;
  /** Nothing is to be seen of it, and which pictures there were by then. */
  brokenAt?: number;
  close: () => void;
};
export type FilmPlayer = ReturnType<typeof createFilmPlayer>;

/**
 * Plays the videos among the cutaways of a project along with it. What they
 * show is only as exact as a browser plays, which is enough to look at.
 */
export function createFilmPlayer(
  projectId: string,
  /** Something else can be seen, although nothing plays. */
  onPicture: () => void = () => undefined,
) {
  const films = new Map<string, Film>();
  const waiting = new Set<() => void>();
  let moment: FilmMoment | undefined;
  /** All videos among the cutaways, in order. */
  let known: readonly Broll[] | undefined;
  let moving: Broll[] = [];
  /** The one that is seen now, and since when it has been on its way. */
  let shown: Film | undefined;
  let since: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function changed() {
    place();
    for (const go of [...waiting]) go();
    onPicture();
  }
  function open(id: string): Film {
    const video = document.createElement("video");
    let url = "";
    let isClosed = false;
    const film: Film = {
      video,
      close() {
        isClosed = true;
        video.pause();
        video.removeAttribute("src");
        video.load();
        video.remove();
        if (url) URL.revokeObjectURL(url);
      },
    };
    const fail = () => {
      if (isClosed || film.brokenAt !== undefined) return;
      film.brokenAt = pictureVersion();
      changed();
    };
    const arrived = async () => {
      await itsPicture(video);
      if (!isClosed) changed();
    };
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.tabIndex = -1;
    video.setAttribute("aria-hidden", "true");
    // Some browsers only have pictures of videos that are part of the page.
    video.style.cssText =
      "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
    // On phones, nothing else comes before it is sent somewhere.
    video.addEventListener("loadedmetadata", place);
    video.addEventListener("loadeddata", arrived);
    video.addEventListener("seeked", arrived);
    video.addEventListener("error", fail);
    document.body.append(video);
    findBrollFile(projectId, id).then((file) => {
      if (isClosed) return;
      if (!file) return fail();
      url = URL.createObjectURL(file);
      video.src = url;
    }, fail);
    return film;
  }

  /** The videos that are needed now or soon, and what is open already. */
  function wanted(time: number) {
    const soon = moving.filter(
      ({ start, end }) => end > time && start < time + SOON,
    );
    const open = moving.filter(({ id }) => films.has(id));
    return [...new Set([...soon, ...open])].slice(0, OPEN);
  }
  /** Has the right videos open, and each of them where it has to be. */
  function place() {
    if (!moment) return;
    const { items, clip, time, speed } = moment;
    if (items !== known) {
      known = items;
      moving = items
        .filter(({ film }) => film)
        .sort((one, other) => one.start - other.start);
    }
    if (!moving.length && !films.size) return;
    const near = wanted(time);
    for (const [id, film] of films) {
      // Somebody may have found the file of a video that was missing.
      const isGone =
        film.brokenAt !== undefined && film.brokenAt !== pictureVersion();
      if (!isGone && near.some((item) => item.id === id)) continue;
      film.close();
      films.delete(id);
    }
    const active = activeBroll(items, time);
    /** What begins until then has to get going now. */
    const next = time + RUN_UP * speed * (clip ? speedOf(clip) : 1);
    let seen: Film | undefined;
    for (const item of near) {
      const film = films.get(item.id) ?? open(item.id);
      films.set(item.id, film);
      if (item === active) {
        seen = film;
        put(film, filmTime(item, item.film!, time, clip), speed);
      }
      // The others wait where they begin.
      else {
        const isNext = item.start > time && item.start < next;
        put(film, item.film!.from ?? 0, isNext ? speed : 0);
      }
    }
    const isWaiting = !speed && !!seen && !hasPicture(seen) && !isBroken(seen);
    if (seen !== shown || !isWaiting) since = undefined;
    shown = seen;
    clearTimeout(timer);
    if (!isWaiting) return;
    since ??= performance.now();
    const left = since + PATIENCE - performance.now();
    if (left > 0) timer = setTimeout(changed, left);
  }

  return {
    /** Has to be called whenever something is about to be drawn. */
    follow(next: FilmMoment) {
      moment = next;
      place();
    },
    /** What a video shows right now, or nothing if it has no picture yet. */
    picture: ((item) => {
      const film = films.get(item.id);
      if (!film || isBroken(film)) return;
      return hasPicture(film) ? film.video : film.still;
    }) satisfies Films,
    /** The picture of this moment, which rests, is about to come. */
    isUnderway: () =>
      since !== undefined && performance.now() < since + PATIENCE,
    /** Waits for the picture of this moment, if there will be one. */
    async ready() {
      const last = performance.now() + LONGEST_WAIT;
      while (
        shown &&
        !isBroken(shown) &&
        !hasArrived(shown) &&
        performance.now() < last
      )
        await new Promise<void>((resolve) => {
          const go = () => {
            clearTimeout(giveUp);
            waiting.delete(go);
            resolve();
          };
          const giveUp = setTimeout(go, last - performance.now());
          waiting.add(go);
        });
    },
    /** Stands still, until something else is about to be drawn. */
    pause() {
      for (const { video } of films.values()) video.pause();
    },
    close() {
      clearTimeout(timer);
      moment = shown = since = undefined;
      for (const film of films.values()) film.close();
      films.clear();
      for (const go of [...waiting]) go();
    },
  };
}

const isBroken = ({ brokenAt }: Film) => brokenAt !== undefined;
/** It shows something, and nothing that has been gone for long. */
const hasPicture = ({ video }: Film) =>
  video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !isLate(video);
/** It shows what it was sent for. */
const hasArrived = (film: Film) =>
  hasPicture(film) && !film.video.seeking && !goesFurther(film.video);

/** Brings a video to where it has to be, as calmly as possible. */
function put(film: Film, time: number, speed: number) {
  const { video } = film;
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) return;
  if (!speed) {
    if (!video.paused) video.pause();
    film.still = undefined;
    if (film.target === time) return;
    film.target = time;
    moveTo(video, time);
    return;
  }
  film.target = undefined;
  if (video.seeking) return;
  const late = time - video.currentTime;
  if (video.paused) {
    // At its end, the last picture stays until it starts over.
    if (video.ended && Math.abs(late) < LATE) return;
    if (Math.abs(late) > LATE) jump(film, time);
    video.playbackRate = speed;
    video.play().catch(() => undefined);
    return;
  }
  if (Math.abs(late) > LOST) return jump(film, time);
  const wanted = 1 + Math.max(-HURRY, Math.min(late * CATCH_UP, HURRY));
  // Once it hurries, it does so until it is in time.
  if (Math.abs(wanted - video.playbackRate / speed) > 0.75 * STEP)
    video.playbackRate = speed * (Math.round(wanted / STEP) * STEP);
}

/** Goes on somewhere else, and shows where it was until it is there. */
function jump(film: Film, time: number) {
  const { video } = film;
  if (hasPicture(film)) {
    const { videoWidth, videoHeight } = video;
    const scale = Math.min(1, STILL_SIDE / Math.max(videoWidth, videoHeight));
    film.still ??= document.createElement("canvas");
    film.still.width = Math.max(1, Math.round(videoWidth * scale));
    film.still.height = Math.max(1, Math.round(videoHeight * scale));
    const { width, height } = film.still;
    film.still.getContext("2d")?.drawImage(video, 0, 0, width, height);
  }
  sendTo(video, time);
}
