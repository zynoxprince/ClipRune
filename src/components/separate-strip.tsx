"use client";
import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { peaksBetween } from "@/lib/fine-wave";
import type { OwnSoundState, PlacedItem } from "@/lib/separate-session";
import type { Fit } from "@/lib/sound-fit";
import { rowsOf } from "@/lib/text-overlays";
import {
  followView,
  isWholeView,
  zoomView,
  type TimelineView,
} from "@/lib/timeline";
import { formatTime } from "@/lib/transcript";
import { followPointer } from "./follow-pointer";
import { COLUMNS, pathOf, placeIn, Strip, timeAt, WAVE_HEIGHT } from "./player";
import player from "./player.module.css";
import styles from "./separate-dialog.module.css";

/** How much nearer somebody gets at once. */
const CLOSER = 4;
/** So few seconds are as near as it gets. */
const CLOSEST = 4;

/** The part of a video that somebody looks at. It goes with the playhead. */
export function useStripView(duration: number, time: number) {
  const [view, setView] = useState<TimelineView>({ start: 0, end: duration });
  const followed = followView(view, time, duration);
  if (followed !== view) setView(followed);
  return {
    view: followed,
    isWhole: isWholeView(followed, duration),
    isClosest: followed.end - followed.start <= CLOSEST,
    zoom: (factor: number) =>
      setView(zoomView(followed, factor, time, duration)),
  };
}

/** Shows less of it, or more. */
export function StripZoom({
  isWhole,
  isClosest,
  zoom,
}: ReturnType<typeof useStripView>) {
  if (isWhole && isClosest) return null;
  return (
    <span className={styles.zoom}>
      <button
        className="icon-button"
        aria-label="See more"
        title="See more of it"
        disabled={isWhole}
        onClick={() => zoom(1 / CLOSER)}
      >
        <ZoomOut size={17} />
      </button>
      <button
        className="icon-button"
        aria-label="Look closer"
        title="Look closer at where the playhead is"
        disabled={isClosest}
        onClick={() => zoom(CLOSER)}
      >
        <ZoomIn size={17} />
      </button>
    </span>
  );
}

/** Loud moments are far louder than others, so quiet ones would vanish. */
const waveOf = (peaks: Float32Array, view: TimelineView, columns: number) =>
  peaksBetween(peaks, view, columns).map(Math.sqrt);

/** A video from its beginning to its end, with the recordings above it. */
export function SeparateStrip({
  label,
  seconds,
  view,
  own,
  placed,
  left,
  time,
  resting,
  beginOf,
  onSeek,
  onMove,
}: {
  label: string;
  /** How long the video is. */
  seconds: number;
  view: TimelineView;
  own: OwnSoundState;
  placed: readonly PlacedItem[];
  /** What is left of its own sound where there is a new one, from 0 to 1. */
  left: number;
  time: number;
  /** Nothing can be moved right now. */
  resting: boolean;
  /** Where one of them begins, if somebody has placed it themselves. */
  beginOf: (id: string) => number | undefined;
  onSeek: (time: number) => void;
  onMove: (id: string, begins: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  /** The one that somebody drags. */
  const [moved, setMoved] = useState("");
  const fine = own.stage === "heard" ? own.fine : undefined;
  const wave = useMemo(() => fine && waveOf(fine, view, COLUMNS), [fine, view]);
  const before = useMemo(() => wave && pathOf(wave), [wave]);
  const after = useMemo(() => {
    if (!wave) return;
    const step = (view.end - view.start) / wave.length;
    const isCovered = (time: number) =>
      placed.some(({ fits }) =>
        fits.some(({ start, end }) => time >= start && time < end),
      );
    return pathOf(
      wave.map((peak, index) =>
        isCovered(view.start + (index + 0.5) * step) ? peak * left : peak,
      ),
    );
  }, [wave, view, placed, left]);
  // Whoever is heard at the same time is seen above each other.
  const { rows, count } = rowsOf(
    placed.map(({ id, fits }) => ({
      ...{ id, start: fits[0].start },
      end: fits[fits.length - 1].end,
    })),
  );

  function drag(event: ReactPointerEvent<HTMLElement>, id: string) {
    const begins = beginOf(id);
    const { width } = track.current!.getBoundingClientRect();
    if (resting || event.button || begins === undefined) return;
    // The playhead stays where it is.
    event.stopPropagation();
    const { clientX } = event;
    const perPixel = (view.end - view.start) / width;
    followPointer(event, {
      move(pointer) {
        setMoved(id);
        onMove(id, begins + (pointer.clientX - clientX) * perPixel);
      },
      done(dragged) {
        setMoved("");
        if (!dragged) onSeek(timeAt(track.current, { clientX }, view));
      },
      cancel() {
        setMoved("");
        onMove(id, begins);
      },
    });
  }
  return (
    <Strip
      track={track}
      label={label}
      view={view}
      duration={seconds}
      time={time}
      rows={Math.max(1, count)}
      resting={resting}
      onSeek={onSeek}
    >
      {[before, after].map(
        (path, index) =>
          path && (
            <svg
              key={index}
              className={`${player.own} ${index ? "" : styles.before}`}
              viewBox={`0 0 ${COLUMNS} ${WAVE_HEIGHT}`}
              preserveAspectRatio="none"
            >
              <path d={path} />
            </svg>
          ),
      )}
      {placed.map(({ id, name, fine, fits }) =>
        fits.map((fit, index) => (
          <Block
            // It has to stay the same while somebody drags it.
            key={`${id} ${index}`}
            {...{ name, fine, fit, view }}
            row={rows.get(id) ?? 0}
            isMovable={beginOf(id) !== undefined}
            isMoved={moved === id}
            onPointerDown={(event) => drag(event, id)}
          />
        )),
      )}
    </Strip>
  );
}

/** A stretch in which one of the recordings is heard. */
function Block({
  name,
  fine,
  fit: { start, end, from, pace },
  view,
  row,
  isMovable,
  isMoved,
  onPointerDown,
}: {
  name: string;
  fine: Float32Array;
  fit: Fit;
  view: TimelineView;
  row: number;
  isMovable: boolean;
  isMoved: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}) {
  // Only what can be seen of it is drawn.
  const [since, until] = [start, end].map((time) =>
    Math.min(view.end, Math.max(view.start, time)),
  );
  const share = (until - since) / (view.end - view.start);
  const columns = Math.max(1, Math.round(share * COLUMNS));
  const first = from + (since - start) * pace;
  const last = from + (until - start) * pace;
  const path = useMemo(
    () => pathOf(waveOf(fine, { start: first, end: last }, columns)),
    [fine, first, last, columns],
  );
  // Somebody can drag it out of the view, and still holds it then.
  if (!share && !isMoved) return null;
  const times = [start, end].map((time) => formatTime(time, true)).join(" – ");
  return (
    <div
      className={[
        player.block,
        ...(isMovable ? [player.movable] : []),
        ...(isMoved ? [player.moved] : []),
      ].join(" ")}
      data-since={since > start || undefined}
      data-on={until < end || undefined}
      style={{ ...placeIn(view, since, until), "--row": row } as CSSProperties}
      title={`${name}: ${isMovable ? "drag to move" : times}`}
      onPointerDown={onPointerDown}
    >
      <svg viewBox={`0 0 ${columns} ${WAVE_HEIGHT}`} preserveAspectRatio="none">
        <path d={path} />
      </svg>
      <span>{name}</span>
    </div>
  );
}
