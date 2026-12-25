import { openCutter, type Cutter } from "./cutout";
import type { Area } from "./cutout-people";
import {
  closeCutout,
  type CutoutWishes,
  type CutPicture,
} from "./cutout-protocol";
import { shownSince } from "./picture-time";

export type CutoutState = {
  /** What finds people is still on its way. */
  isLoading: boolean;
  /** Why nobody can be found, until somebody tries again. */
  problem?: string;
};

/** Whatever is further away than this shows something else, in seconds. */
const JUMP = 0.3;
/** Closer than any two pictures. */
const SAME = 0.0005;
/** After so many milliseconds, any picture is better than the one before. */
const PATIENCE = 500;
/** Whoever only compares things comes back sooner than after so many. */
const IDLE = 20_000;

/** A picture of a video that somebody has asked about, or could. */
type Moment = {
  source: string;
  time: number;
  wishes: CutoutWishes;
  /** When it was looked at while it played, by the clock of the page. */
  playedAt?: number;
  /** The video has jumped to something else since then. */
  isGone?: boolean;
};
/** What has to be known about what a video shows, if anything, and where. */
type Need = { wishes?: CutoutWishes; area: Area };
export type CutoutPlayer = ReturnType<typeof createCutoutPlayer>;

/**
 * Finds the people in what a video shows, one picture after the other. That
 * takes a moment, so what is seen is a little late, but its parts always belong
 * together.
 */
export function createCutoutPlayer({
  longest = 1920,
  onPicture = () => undefined,
  onState = () => undefined,
}: {
  /** Pictures are kept in this size at most, by their longest side. */
  longest?: number;
  /** Something else can be seen, although nothing plays. */
  onPicture?: () => void;
  onState?: (state: CutoutState) => void;
} = {}) {
  let cutter: Cutter | undefined;
  let isReady = false;
  let problem: Error | undefined;
  /** What is there to be seen right now. */
  let known: (CutPicture & { moment: Moment; wasSeen: boolean }) | undefined;
  /** What somebody has asked about last. */
  let asked: Moment | undefined;
  /** What the video shows. */
  let now: Moment | undefined;
  let isBusy = false;
  let isClosed = false;
  /** Since when a picture has been missing. */
  let since: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Set<() => void>();
  const canvases = [0, 1].map(() => document.createElement("canvas"));

  const tell = () =>
    onState({ isLoading: !!cutter && !isReady, problem: problem?.message });
  function changed() {
    const everybody = [...waiting];
    waiting.clear();
    for (const goOn of everybody) goOn();
    if (!isClosed) onPicture();
  }
  function stop(reason?: Error) {
    cutter?.close();
    if (known) closeCutout(known.cutout);
    cutter = known = asked = now = since = undefined;
    isReady = isBusy = false;
    problem = reason;
    clearTimeout(timer);
    clearTimeout(idle);
    idle = undefined;
    tell();
  }
  function fail(error: unknown) {
    stop(
      error instanceof Error
        ? error
        : new Error("Nobody could be found in this picture. Try again."),
    );
    changed();
  }
  function open() {
    try {
      const opened = (cutter = openCutter());
      tell();
      opened.ready.then(
        () => {
          if (cutter !== opened) return;
          isReady = true;
          tell();
          changed();
        },
        (error) => {
          if (cutter === opened) fail(error);
        },
      );
    } catch (error) {
      fail(error);
    }
  }

  /** Keeps what a video shows, and has the people in it found. */
  async function ask(user: Cutter, video: HTMLVideoElement, area: Area) {
    const before = asked;
    const moment = (asked = now!);
    const isNew =
      before?.source !== moment.source ||
      !isNear(before.time, moment.time, JUMP);
    isBusy = true;
    try {
      const picture = canvases.find((canvas) => canvas !== known?.picture)!;
      const { videoWidth, videoHeight } = video;
      const scale = Math.min(1, longest / Math.max(videoWidth, videoHeight));
      const width = Math.max(1, Math.round(videoWidth * scale));
      const height = Math.max(1, Math.round(videoHeight * scale));
      if (picture.width !== width) picture.width = width;
      if (picture.height !== height) picture.height = height;
      const context = picture.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable.");
      context.drawImage(video, 0, 0, width, height);
      const cutout = await user.cut(
        picture,
        { width, height },
        { area, isNew, ...moment.wishes },
      );
      if (cutter !== user) return closeCutout(cutout);
      if (known) closeCutout(known.cutout);
      known = {
        ...{ picture, cutout, pictureTime: moment.time },
        ...{ moment, wasSeen: false },
      };
      isBusy = false;
      changed();
    } catch (error) {
      if (cutter === user) fail(error);
    }
  }
  /** What has been found out does not help with what is seen from now on. */
  function leave() {
    for (const moment of [known?.moment, asked])
      if (moment) moment.isGone = true;
  }
  /** Exactly this picture is known, and all that somebody needs of it. */
  const isKnown = (wishes: CutoutWishes) =>
    !!known && !!now && isSame(known.moment, now) && suits(known, wishes);

  /**
   * Has to be called whenever something is about to be drawn. Tells what to draw
   * instead of the video, unless that is right as it is.
   */
  function follow(
    video: HTMLVideoElement,
    {
      wishes,
      area,
      isThere,
      isResting,
    }: Need & {
      /** The video shows its picture, and not that of another moment. */
      isThere: boolean;
      /** Nothing plays, so only the picture of this very moment is right. */
      isResting: boolean;
    },
  ): CutPicture | undefined {
    clearTimeout(timer);
    if (problem || isClosed || !video.videoWidth) return;
    if (!wishes) {
      leave();
      since = undefined;
      // While it plays, they could matter at any moment.
      if (!isResting) wake();
      else if (cutter) idle ??= setTimeout(stop, IDLE);
      return;
    }
    wake();
    if (!cutter) return;
    const source = video.currentSrc;
    if (isThere) {
      const time = shownSince(video) ?? video.currentTime;
      const before = now?.source === source ? now : undefined;
      if (!isResting) {
        if (!before || !leadsTo(before, time, video.playbackRate)) leave();
        // Loading can take long, and then it is better to see something.
      } else if (isReady && !(before && isNear(before.time, time, SAME)))
        since = undefined;
      const playedAt = isResting ? undefined : performance.now();
      now = { source, time, wishes, playedAt };
      const isAsked = asked && isSame(asked, now) && isLike(asked, now);
      if (isReady && !isBusy && !isAsked) void ask(cutter, video, area);
    }
    if (known?.moment.source === source && suits(known, wishes)) {
      const isRight = isResting ? isKnown(wishes) : !known.moment.isGone;
      // Whoever drags the playhead sees what comes, even if that is late.
      if (isRight || (isResting && !known.wasSeen)) {
        known.wasSeen = true;
        if (isRight) since = undefined;
        return known;
      }
    }
    since ??= performance.now();
    const left = since + PATIENCE - performance.now();
    if (isResting && left > 0) timer = setTimeout(changed, left);
  }
  /** It is needed now, or about to be. */
  function wake() {
    clearTimeout(idle);
    idle = undefined;
    if (!cutter) open();
  }

  return {
    follow,
    /** There is something that nobody has seen yet. */
    hasNews: () => !!known && !known.wasSeen,
    /** The people in what is seen right now are about to be found. */
    isUnderway: () =>
      since !== undefined && performance.now() < since + PATIENCE,
    /**
     * Waits until the people in what a video shows are known, or could be if
     * they do not matter yet. The video has to stand still.
     */
    async ready(video: HTMLVideoElement, need: Need): Promise<void> {
      while (!isClosed) {
        if (problem) throw problem;
        if (need.wishes)
          follow(video, { ...need, isThere: true, isResting: true });
        else wake();
        if (need.wishes ? isKnown(need.wishes) : isReady) return;
        if (!problem)
          await new Promise<void>((resolve) => waiting.add(resolve));
      }
    },
    /** Somebody wants to give it another chance. */
    retry() {
      problem = undefined;
      tell();
      changed();
    },
    close() {
      isClosed = true;
      stop();
      changed();
      // Safari frees big canvases late, unless they are small.
      for (const canvas of canvases) canvas.width = canvas.height = 1;
    },
  };
}

const isNear = (one: number, other: number, most: number) =>
  Math.abs(one - other) <= most;
/**
 * Whether a video has just gone on to this moment. At a high speed, or where a
 * lot is going on, that can be far away from what was drawn last.
 */
const leadsTo = ({ time, playedAt }: Moment, next: number, speed: number) =>
  isNear(time, next, JUMP) ||
  (playedAt !== undefined &&
    isNear(time + ((performance.now() - playedAt) / 1000) * speed, next, JUMP));
const isSame = (one: Moment, other: Moment) =>
  one.source === other.source &&
  !one.isGone &&
  isNear(one.time, other.time, SAME);
/** Whether the same has to be known about both. */
const isLike = ({ wishes: one }: Moment, { wishes: other }: Moment) =>
  one.blur === other.blur && !!one.rim === !!other.rim;
/** Without its blurred copy, a picture would look as it was recorded. */
const suits = ({ cutout }: CutPicture, wishes: CutoutWishes) =>
  !wishes.blur || !!cutout.behind;
