"use client";
import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { HeardClip } from "@/lib/listen";
import { ownGains, type VoiceOver } from "@/lib/overdub";
import { waveformPath } from "@/lib/timeline";
import { formatTime } from "@/lib/transcript";
import {
  beginAt,
  heardPieces,
  rangeOf,
  talkTimes,
  type VoiceTake,
} from "@/lib/voice-takes";
import { ownWave, voiceWave } from "@/lib/voice-wave";
import { followPointer } from "./follow-pointer";
import styles from "./voice-dialog.module.css";

/** Every one of them is about two pixels wide. */
const COLUMNS = 320;
/** The height of a wave, in units of its own. */
const HEIGHT = 20;
const pathOf = (peaks: readonly number[]) =>
  waveformPath({ peaks, duration: COLUMNS }, HEIGHT / 2, HEIGHT / 2 - 0.5);
const NOBODY: Pick<VoiceOver, "takes"> & Partial<VoiceOver> = { takes: [] };

/** The second under the pointer, for a clip that is so long. */
function timeAt(
  track: HTMLElement | null,
  { clientX }: Pick<PointerEvent, "clientX">,
  duration: number,
): number {
  if (!track) return 0;
  const { left, width } = track.getBoundingClientRect();
  return Math.min(1, Math.max(0, (clientX - left) / width)) * duration;
}

/** A clip from its beginning to its end, with everything that is said over it. */
export function VoiceStrip({
  duration,
  sound,
  voiceOver = NOBODY,
  time,
  recordsFrom,
  resting,
  onSeek,
  onMove,
}: {
  /** How long the finished clip is. */
  duration: number;
  /** What is heard in it without that, as far as that is known. */
  sound?: HeardClip;
  voiceOver?: typeof NOBODY;
  /** The playhead, in seconds of the finished clip. */
  time: number;
  /** Where a recording has begun that goes on now. */
  recordsFrom?: number;
  /** Nothing can be moved right now. */
  resting: boolean;
  onSeek: (time: number) => void;
  onMove: (id: string, time: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  /** A take that somebody drags, and where that would begin. */
  const [moved, setMoved] = useState<{ id: string; at: number } | null>(null);
  const { takes, own = "keep", left = 100 } = voiceOver;
  const shown = useMemo(
    () =>
      takes.map((take) =>
        take.id === moved?.id ? beginAt(take, moved.at, duration) : take,
      ),
    [takes, moved, duration],
  );
  const pieces = useMemo(() => heardPieces(shown, duration), [shown, duration]);
  const voicePath = useMemo(
    () => pathOf(voiceWave(pieces, duration, COLUMNS)),
    [pieces, duration],
  );
  const ownPath = useMemo(() => {
    if (!sound) return;
    const gains = ownGains({ own, left }, talkTimes(pieces), duration);
    return pathOf(ownWave(sound.range, sound.waveform, COLUMNS, gains));
  }, [sound, pieces, own, left, duration]);

  const columns = (seconds: number) => (seconds / duration) * COLUMNS;
  const share = (seconds: number) => `${(seconds / duration) * 100}%`;
  const place = (from: number, to: number): CSSProperties => ({
    left: share(from),
    width: share(to - from),
  });
  function scrub(event: ReactPointerEvent<HTMLElement>) {
    if (resting || event.button) return;
    onSeek(timeAt(track.current, event, duration));
    followPointer(event, {
      threshold: 0,
      move: (pointer) => onSeek(timeAt(track.current, pointer, duration)),
    });
  }
  function drag(event: ReactPointerEvent<HTMLElement>, take: VoiceTake) {
    if (resting || event.button) return;
    // The playhead stays where it is.
    event.stopPropagation();
    const [from] = rangeOf(take);
    const grabbed = timeAt(track.current, event, duration) - from;
    let at = from;
    followPointer(event, {
      move(pointer) {
        const wanted = timeAt(track.current, pointer, duration) - grabbed;
        [at] = rangeOf(beginAt(take, wanted, duration));
        setMoved({ id: take.id, at });
      },
      done(dragged) {
        setMoved(null);
        if (dragged) onMove(take.id, at);
        else onSeek(from);
      },
      cancel: () => setMoved(null),
    });
  }
  return (
    <div className={`${styles.strip} ${resting ? styles.resting : ""}`}>
      <div ref={track} className={styles.track} onPointerDown={scrub}>
        <div className={styles.lanes} aria-hidden="true">
          {ownPath && (
            <svg
              className={styles.own}
              viewBox={`0 0 ${COLUMNS} ${HEIGHT}`}
              preserveAspectRatio="none"
            >
              <path d={ownPath} />
            </svg>
          )}
          {shown.map((take, index) => {
            const [from, until] = rangeOf(take);
            const to = Math.min(duration, until);
            return (
              <div
                key={take.id}
                className={`${styles.take} ${take.id === moved?.id ? styles.moved : ""}`}
                style={place(from, to)}
                title={`${take.name}: drag to move`}
                onPointerDown={(event) => drag(event, takes[index])}
              >
                {/* Whatever is heard over it is heard here as well. */}
                <svg
                  viewBox={`${columns(from)} 0 ${columns(to - from)} ${HEIGHT}`}
                  preserveAspectRatio="none"
                >
                  <path d={voicePath} />
                </svg>
                <span>{take.name}</span>
              </div>
            );
          })}
          {recordsFrom !== undefined && (
            <div
              className={styles.running}
              style={place(recordsFrom, Math.max(recordsFrom, time))}
            />
          )}
        </div>
        <input
          type="range"
          aria-label="Position in the clip"
          aria-valuetext={formatTime(time, true)}
          min={0}
          max={duration}
          step={0.05}
          value={Math.min(time, duration)}
          disabled={resting}
          onChange={(event) => onSeek(Number(event.target.value))}
        />
        <i className={styles.playhead} style={{ left: share(time) }} />
      </div>
    </div>
  );
}
