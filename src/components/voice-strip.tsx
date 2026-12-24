"use client";
import {
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { HeardClip } from "@/lib/listen";
import { ownGains, type VoiceOver } from "@/lib/overdub";
import {
  beginAt,
  heardPieces,
  rangeOf,
  talkTimes,
  type VoiceTake,
} from "@/lib/voice-takes";
import { ownWave, voiceWave } from "@/lib/voice-wave";
import { followPointer } from "./follow-pointer";
import { COLUMNS, pathOf, placeIn, Strip, timeAt, WAVE_HEIGHT } from "./player";
import player from "./player.module.css";
import styles from "./voice-dialog.module.css";

const NOBODY: Pick<VoiceOver, "takes"> & Partial<VoiceOver> = { takes: [] };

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

  const view = { start: 0, end: duration };
  const columns = (seconds: number) => (seconds / duration) * COLUMNS;
  function drag(event: ReactPointerEvent<HTMLElement>, take: VoiceTake) {
    if (resting || event.button) return;
    // The playhead stays where it is.
    event.stopPropagation();
    const [from] = rangeOf(take);
    const grabbed = timeAt(track.current, event, view) - from;
    let at = from;
    followPointer(event, {
      move(pointer) {
        const wanted = timeAt(track.current, pointer, view) - grabbed;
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
    <Strip
      track={track}
      label="Position in the clip"
      view={view}
      duration={duration}
      time={time}
      resting={resting}
      onSeek={onSeek}
    >
      {ownPath && (
        <svg
          className={player.own}
          viewBox={`0 0 ${COLUMNS} ${WAVE_HEIGHT}`}
          preserveAspectRatio="none"
        >
          <path d={ownPath} />
        </svg>
      )}
      {shown.map((take, index) => {
        const [from, until] = rangeOf(take);
        const to = Math.min(duration, until);
        const isMoved = take.id === moved?.id;
        return (
          <div
            key={take.id}
            className={`${player.block} ${player.movable} ${isMoved ? player.moved : ""}`}
            style={placeIn(view, from, to)}
            title={`${take.name}: drag to move`}
            onPointerDown={(event) => drag(event, takes[index])}
          >
            {/* Whatever is heard over it is heard here as well. */}
            <svg
              viewBox={`${columns(from)} 0 ${columns(to - from)} ${WAVE_HEIGHT}`}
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
          style={placeIn(view, recordsFrom, Math.max(recordsFrom, time))}
        />
      )}
    </Strip>
  );
}
