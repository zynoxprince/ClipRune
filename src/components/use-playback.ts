"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { cutAt, outputTimeAt, speedOf } from "@/lib/cuts";
import type { SoundPlayer } from "@/lib/sound-player";
import type { Clip, Project } from "@/lib/types";
import { goesFurther, goStraight, moveTo, sendTo } from "@/lib/video-moves";

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** Closer than this to the end counts as having finished. */
const END_SLACK = 0.05;
/** A video's clock is this much coarser than the times it is asked for. */
const ROUNDING = 0.001;
/** Pictures that take longer than this to come do not say when the next will. */
const LONGEST_STEP = 0.05;
/** The time of a finished clip, or undefined outside of it. */
const clipTime = (clip: Clip | undefined, time: number) =>
  clip && time >= clip.start - ROUNDING && time < clip.end
    ? outputTimeAt(clip, time)
    : undefined;

export type Playback = ReturnType<typeof usePlayback>;

/**
 * The playhead of the editor. It follows the source video, or a plain clock
 * for the animated sample, and leaves out what the selected clip removes.
 */
export function usePlayback({
  project,
  clip,
  videoRef,
  sound,
  onBlocked,
}: {
  project: Project | null;
  /** Playing inside this clip stops, or repeats, at its end. */
  clip?: Clip;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Mixes what is heard inside a clip. */
  sound: SoundPlayer;
  onBlocked: () => void;
}) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [loop, setLoop] = useState(false);
  const [muted, setMuted] = useState(false);
  const duration = project?.duration ?? 0;
  /** What the running clock needs without restarting on every edit. */
  const live = useRef({ time, playing, clip, duration, loop, speed });
  useLayoutEffect(() => {
    Object.assign(live.current, { playing, clip, duration, loop, speed });
  });
  /** Whether this run belongs to the clip or continues through the source. */
  const withinClip = useRef(true);
  /** Where this run ends, if somebody only wanted to hear so much. */
  const until = useRef(Infinity);
  /** The video was told to play, and has not begun yet. */
  const beginning = useRef<Promise<void>>(undefined);

  /** A clip can play faster or slower than the video that it is from. */
  const rate = useCallback(() => {
    const { clip, speed } = live.current;
    return speed * (clip && withinClip.current ? speedOf(clip) : 1);
  }, []);
  const adjustRate = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    // Loading another source resets the rate to the default one.
    video.defaultPlaybackRate = rate();
    video.playbackRate = rate();
  }, [rate, videoRef]);

  const show = useCallback((value: number) => {
    live.current.time = value;
    setTime(value);
  }, []);
  /** The video has arrived, unless it is where the playhead was put anyway. */
  const arrive = useCallback(
    (value: number) => {
      const video = videoRef.current;
      if (video && goesFurther(video)) return;
      if (Math.abs(value - live.current.time) > ROUNDING) show(value);
    },
    [show, videoRef],
  );
  /** The exact playhead: the displayed time only updates ten times a second. */
  const now = useCallback(() => {
    const { playing, time, duration } = live.current;
    const media = playing ? videoRef.current?.currentTime : undefined;
    return media !== undefined && Number.isFinite(media)
      ? Math.min(duration || media, Math.max(0, media))
      : time;
  }, [videoRef]);
  const stop = useCallback(() => {
    until.current = Infinity;
    beginning.current = undefined;
    videoRef.current?.pause();
    setPlaying(false);
  }, [videoRef]);
  const seek = useCallback(
    (value: number) => {
      stop();
      const next = Math.min(Math.max(0, value), live.current.duration);
      show(next);
      if (videoRef.current) moveTo(videoRef.current, next);
    },
    [show, stop, videoRef],
  );
  const pause = useCallback(() => {
    const exact = now();
    stop();
    show(exact);
  }, [now, show, stop]);
  const start = useCallback(() => {
    const { clip, time } = live.current;
    // Past a clip's end the source plays on, so people can listen for more.
    withinClip.current =
      !!clip && time < clip.end && until.current === Infinity;
    adjustRate();
    const video = videoRef.current;
    if (video || project?.demo)
      sound.play(
        video ?? undefined,
        withinClip.current ? clipTime(clip, time) : undefined,
      );
    if (video) {
      goStraight(video);
      const begun = video.play();
      beginning.current = begun;
      // Somebody can stop it, or start it again, before that is decided.
      const settle = (next: () => void) => () => {
        if (beginning.current !== begun) return;
        beginning.current = undefined;
        next();
      };
      begun.then(
        settle(() => setPlaying(true)),
        settle(onBlocked),
      );
    } else if (project?.demo) setPlaying(true);
  }, [videoRef, sound, onBlocked, project?.demo, adjustRate]);
  const play = useCallback(() => {
    const { clip, duration, time } = live.current;
    const end = clip?.end ?? duration;
    if (Math.abs(time - end) <= END_SLACK || time >= duration - END_SLACK)
      seek(clip?.start ?? 0);
    start();
  }, [seek, start]);
  const toggle = useCallback(() => {
    if (live.current.playing || beginning.current) pause();
    else play();
  }, [pause, play]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    let shown = last;
    const tick = (timestamp: number) => {
      const video = videoRef.current;
      const { clip, duration, loop, speed } = live.current;
      const step = ((timestamp - last) / 1000) * rate();
      let position = video ? video.currentTime : live.current.time + step;
      last = timestamp;
      // By the next time it would be too late: what comes after a clip can be
      // another video, of which nobody should see a single picture.
      const soon = position + (video ? Math.min(step, LONGEST_STEP) : 0);
      const move = (value: number) => {
        position = value;
        if (video) sendTo(video, value);
      };
      const bounded = withinClip.current ? clip : undefined;
      // Playing a tightened clip jumps over its removed ranges.
      const cut = bounded && cutAt(bounded, soon);
      if (cut) move(cut.end);
      const end = Math.min(bounded?.end ?? duration, until.current);
      if (Math.max(soon, position) >= end || video?.ended) {
        if (!loop || until.current < Infinity) {
          stop();
          show(end);
          // It may have gone on for a moment before it was told to stop.
          if (video && end < duration) moveTo(video, end);
          return;
        }
        move(bounded?.start ?? 0);
        if (video?.paused) void video.play().catch(() => setPlaying(false));
      }
      live.current.time = position;
      sound.follow(video ?? undefined, clipTime(bounded, position), speed);
      // The canvas paints at display cadence; text and controls only need 10 Hz.
      if (timestamp - shown >= 100) {
        setTime(position);
        shown = timestamp;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      sound.pause();
    };
  }, [playing, project?.id, rate, show, sound, stop, videoRef]);

  useEffect(adjustRate);

  return {
    time,
    playing,
    speed,
    loop,
    muted,
    now,
    seek,
    stop,
    toggle,
    /**
     * Start playing somewhere, to hear how that sounds. With an end, it is the
     * recording itself that is heard up to there, whatever clips make of it.
     */
    playFrom: useCallback(
      (value: number, end = Infinity) => {
        seek(value);
        until.current = end;
        start();
      },
      [seek, start],
    ),
    /** Move the playhead without touching the video, for one still loading. */
    show,
    arrive,
    setSpeed,
    setLoop,
    setMuted,
    /** The video ran out before the clock noticed its clip had ended. */
    onEnded: useCallback(() => {
      if (!live.current.loop) setPlaying(false);
    }, []),
  };
}

/** Plays something once and as it is, and then goes back to before. */
export function usePlainPlayback(
  { muted, speed, loop, setMuted, setSpeed, setLoop }: Playback,
  /** Something else is heard that should not be heard together with it. */
  isSilent: boolean,
) {
  const [before] = useState({ muted, speed, loop });
  useEffect(() => {
    setSpeed(1);
    setLoop(false);
    return () => {
      setSpeed(before.speed);
      setLoop(before.loop);
      setMuted(before.muted);
    };
  }, [before, setSpeed, setLoop, setMuted]);
  useEffect(() => setMuted(isSilent), [isSilent, setMuted]);
}
