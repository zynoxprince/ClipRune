"use client";
import {
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { movementIn } from "@/lib/appearance";
import { sharesFrame, shownCutaway } from "@/lib/broll-render";
import type { OverlayBox } from "@/lib/overlay-render";
import {
  canReframe,
  captionsFixed,
  cardPlace,
  cutawayAxis,
  moveCard,
  moveCutaway,
  movePicture,
  panelAt,
  placeText,
  SAFE_ZONE,
  zoomPicture,
} from "@/lib/reframe";
import type { Clip, Project, VisualSettings } from "@/lib/types";
import { followPointer } from "./follow-pointer";
import type { TextPlacement } from "./preview";
import { useWheel, wheelZoom } from "./use-wheel";
import styles from "./preview-handles.module.css";

type Style = Partial<VisualSettings>;
/** Something else on the picture may have moved: a cutaway. */
export type PictureDraft = Style & Pick<Project, "broll">;
/** What can be grabbed, with the limits of its setting. */
const TEXTS = [
  {
    id: "wave",
    label: "Sound wave",
    setting: "wavePosition",
    min: 4,
    max: 96,
  },
  {
    id: "headline",
    label: "Title",
    setting: "headlinePosition",
    min: 5,
    max: 90,
  },
  {
    id: "caption",
    label: "Captions",
    setting: "captionPosition",
    min: 10,
    max: 90,
  },
] as const;
type TextId = (typeof TEXTS)[number]["id"];

/**
 * Lets people grab what they see: drag captions, the title and a sound wave up
 * or down, and the picture to aim the crop or to move its card. Everything here
 * is also a slider in the inspector, so this layer stays hidden from assistive
 * technology.
 */
export function PreviewHandles({
  project,
  clip,
  time,
  playing,
  text,
  safeZones,
  onDraft,
  onStyle,
  onCutaways,
  onProblem,
  onText,
  onClick,
}: {
  /** The project as it is shown, including a drag in progress. */
  project: Project;
  clip?: Clip;
  time: number;
  playing: boolean;
  text: TextPlacement;
  safeZones: boolean;
  /** Shows a change while it is being made; null returns to what is saved. */
  onDraft: (changes: PictureDraft | null) => void;
  /** Called once, when the drag is finished. */
  onStyle: (changes: Style) => void;
  onCutaways: (broll: Project["broll"]) => void;
  onProblem: (message: string) => void;
  onText: (text: TextId) => void;
  onClick: () => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  /** Releasing a drag also counts as a click for the browser. */
  const dragged = useRef(false);
  const [grabbed, setGrabbed] = useState<TextId | "picture" | null>(null);
  const [guide, setGuide] = useState<number>();
  const vertical = project.aspect === "9:16";
  const cutaway = shownCutaway(project, time);
  const half = sharesFrame(cutaway);
  const aimable = !!cutaway && !!cutawayAxis(project, cutaway);
  const fixed = captionsFixed(project, cutaway, time);
  // Focus points belong to one moment, which a playing video does not have.
  const moving = project[movementIn(project)];
  const movable =
    (!cutaway || half) &&
    canReframe(project, { time, clip, half }) &&
    !(playing && moving?.length);
  const card = !cutaway && project.frameMode === "card" && cardPlace(project);

  useWheel(layer, (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (project.demo || project.frameMode === "fit") return;
    if (cutaway && !half) return;
    onStyle(zoomPicture(project, wheelZoom(event), panelUnder(event)));
  });
  /** The half of the frame that is pointed at. */
  function panelUnder({
    clientX,
    clientY,
  }: {
    clientX: number;
    clientY: number;
  }) {
    const box = layer.current!.getBoundingClientRect();
    return panelAt(project, {
      x: (clientX - box.left) / box.width,
      y: (clientY - box.top) / box.height,
    });
  }

  function drag(
    event: ReactPointerEvent<HTMLElement>,
    what: TextId | "picture",
    change: (by: { x: number; y: number }) => PictureDraft,
  ) {
    dragged.current = false;
    if (event.button !== 0 || !layer.current) return;
    event.stopPropagation();
    const box = layer.current.getBoundingClientRect();
    const from = { x: event.clientX, y: event.clientY };
    let changes: PictureDraft | null = null;
    const stop = () => {
      setGrabbed(null);
      setGuide(undefined);
      onDraft(null);
    };
    followPointer(event, {
      move: (pointer) => {
        dragged.current = true;
        try {
          changes = change({
            x: (pointer.clientX - from.x) / box.width,
            y: (pointer.clientY - from.y) / box.height,
          });
        } catch (error) {
          // Only a full list of focus points can refuse another one.
          changes = null;
          if (error instanceof Error) onProblem(error.message);
          return;
        }
        setGrabbed(what);
        onDraft(changes);
      },
      done: () => {
        stop();
        if (changes?.broll) onCutaways(changes.broll);
        else if (changes) onStyle(changes);
      },
      cancel: stop,
    });
  }
  /** Up and down moves a card, and sideways chooses what is seen on it. */
  function grabCard(
    event: ReactPointerEvent<HTMLElement>,
    { middle, height, min, max }: ReturnType<typeof cardPlace>,
  ) {
    const box = event.currentTarget.getBoundingClientRect();
    const start = project;
    let aiming: boolean | undefined;
    drag(event, "picture", (by) => {
      // Hands do not move in straight lines, so the first few pixels decide.
      aiming ??=
        movable && Math.abs(by.x * box.width) > Math.abs(by.y * box.height);
      if (aiming) return movePicture(start, { time, clip }, { x: by.x, y: 0 });
      const placed = placeText(middle + by.y * 100, height, {
        vertical,
        min,
        max,
      });
      setGuide(placed.guide);
      return moveCard(start, placed.position);
    });
  }
  function grabPicture(event: ReactPointerEvent<HTMLElement>) {
    if (card) return grabCard(event, card);
    const panel = panelUnder(event);
    const start = project;
    drag(event, "picture", (by) => {
      if (!cutaway || (half && panel === 1))
        return movable
          ? movePicture(start, { time, clip, panel, half }, by)
          : {};
      if (!aimable) return {};
      const aimed = moveCutaway(start, cutaway, time, by);
      return {
        broll: start.broll?.map((item) =>
          item.id === cutaway.item.id ? { ...item, ...aimed } : item,
        ),
      };
    });
  }
  function grabText(
    event: ReactPointerEvent<HTMLElement>,
    { id, setting, min, max }: (typeof TEXTS)[number],
    box: OverlayBox,
  ) {
    const center = (box.y + box.height / 2) * 100;
    drag(event, id, (by) => {
      const placed = placeText(center + by.y * 100, box.height * 100, {
        vertical,
        min,
        max,
      });
      setGuide(placed.guide);
      return { [setting]: placed.position };
    });
  }
  // Acting on release would move a tap's click to whatever opens underneath.
  function click(event: MouseEvent, action: () => void) {
    event.stopPropagation();
    if (!dragged.current) action();
  }

  const movingText = grabbed && grabbed !== "picture";
  return (
    <div
      ref={layer}
      aria-hidden="true"
      className={`${styles.layer} ${movable || aimable || card ? styles.movable : ""} ${grabbed ? styles.dragging : ""}`}
      onPointerDown={grabPicture}
      onClick={(event) => click(event, onClick)}
    >
      {vertical && (safeZones || movingText) && (
        <div className={styles.zones}>
          <span
            style={{
              inset: `${SAFE_ZONE.top}% ${SAFE_ZONE.right}% ${SAFE_ZONE.bottom}% ${SAFE_ZONE.left}%`,
            }}
          />
          {safeZones && <small>Apps cover the shaded area</small>}
        </div>
      )}
      {guide !== undefined && (
        <i className={styles.guide} style={{ top: `${guide}%` }} />
      )}
      {TEXTS.map((part) => {
        const box = text[part.id];
        const still = fixed && part.id === "caption";
        return (
          box && (
            <div
              key={part.id}
              className={`${styles.text} ${still ? styles.still : ""} ${grabbed === part.id ? styles.grabbed : ""}`}
              style={boxStyle(box)}
              title={
                still
                  ? `${part.label}: click to style`
                  : `${part.label}: drag to move, click to style`
              }
              onPointerDown={
                still ? undefined : (event) => grabText(event, part, box)
              }
              onClick={(event) => click(event, () => onText(part.id))}
            >
              <span>{part.label}</span>
            </div>
          )
        );
      })}
    </div>
  );
}

const boxStyle = ({ x, y, width, height }: OverlayBox): CSSProperties => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
  width: `${width * 100}%`,
  height: `${height * 100}%`,
});
