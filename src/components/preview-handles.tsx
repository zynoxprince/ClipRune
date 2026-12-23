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
import { SAFE_ZONE } from "@/lib/framing";
import type { OverlayBox } from "@/lib/overlay-render";
import {
  aimAgain,
  canReframe,
  captionsFixed,
  cardPlace,
  cornerView,
  cutawayAxis,
  moveCard,
  moveCutaway,
  movePicture,
  ownSceneAt,
  panelAt,
  placeAnywhere,
  placeDivider,
  placeText,
  roomOf,
  zoomPicture,
  type Guides,
} from "@/lib/reframe";
import { isShared, videoPanel } from "@/lib/split-view";
import { largestSize, TEXT_SIZE } from "@/lib/text-overlays";
import { turned, type DrawnText } from "@/lib/text-render";
import {
  ASPECTS,
  isWide,
  type Clip,
  type Project,
  type TextOverlay,
  type VisualSettings,
} from "@/lib/types";
import { followPointer } from "./follow-pointer";
import type { TextPlacement } from "./preview";
import type { Pointed } from "./use-scenes";
import { useWheel, wheelZoom } from "./use-wheel";
import styles from "./preview-handles.module.css";

type Style = Partial<VisualSettings>;
/** Something else on the picture may have moved: a cutaway, or a text. */
export type PictureDraft = Style & Pick<Project, "broll"> & Pick<Clip, "texts">;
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
export type TextId = (typeof TEXTS)[number]["id"];
/** What the texts that somebody has written can do. */
export type WrittenTexts = {
  /** The one with its settings open. */
  opened?: string;
  onOpen: (id: string) => void;
  /** Opens it to write something else. */
  onWrite: (id: string) => void;
  /** Called once, when a drag is finished. */
  onChange: (texts: TextOverlay[]) => void;
};

type Point = { x: number; y: number };
type Pointer = { clientX: number; clientY: number };
/** Where that is on something, as shares of it. */
function pointIn(element: Element, { clientX, clientY }: Pointer): Point {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: (clientX - left) / width, y: (clientY - top) / height };
}
/** Turned by hand, a text is easily almost straight. */
const STRAIGHT = 3;
function steady(angle: number) {
  const turn = ((((angle + 180) % 360) + 360) % 360) - 180;
  const near = Math.round(turn / 45) * 45;
  return Math.abs(turn - near) < STRAIGHT ? near : Math.round(turn);
}

/**
 * Lets people grab what they see: drag captions, the title and a sound wave up
 * or down, their own texts to anywhere, the picture to aim the crop or to move
 * its card, and the line between two views. Everything here is also a setting in
 * the inspector, so this layer stays hidden from assistive technology.
 */
export function PreviewHandles({
  project,
  clip,
  time,
  playing,
  text,
  written,
  safeZones,
  onDraft,
  onStyle,
  onCutaways,
  onProblem,
  onText,
  onClick,
  onDoubleClick,
}: {
  /** The project and clip as they are shown, including a drag in progress. */
  project: Project;
  clip?: Clip;
  time: number;
  playing: boolean;
  text: TextPlacement;
  written: WrittenTexts;
  safeZones: boolean;
  /** Shows a change while it is being made; null returns to what is saved. */
  onDraft: (changes: PictureDraft | null) => void;
  /** Called once, when the drag is finished. */
  onStyle: (changes: Style) => void;
  onCutaways: (broll: Project["broll"]) => void;
  onProblem: (message: string) => void;
  onText: (text: TextId) => void;
  /** Tells the first click of two from the second one. */
  onClick: (first: boolean) => void;
  /** Somebody points at something in the video. */
  onDoubleClick: (at: Omit<Pointed, "time">) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  /** Releasing a drag also counts as a click for the browser. */
  const dragged = useRef(false);
  /** A kind of text, the id of one somebody wrote, the picture or the line. */
  const [grabbed, setGrabbed] = useState<string | null>(null);
  const [guides, setGuides] = useState<Guides>({});
  const vertical = project.aspect === "9:16";
  const cutaway = shownCutaway(project, time);
  const half = sharesFrame(cutaway);
  const aimable = !!cutaway && !!cutawayAxis(project, cutaway, time);
  const fixed = captionsFixed(project, cutaway, time);
  /** Next to a view that shows a whole screen, the other one can still move. */
  function canMove(panel: 0 | 1) {
    if (cutaway && !half) return false;
    // Focus points belong to one moment, which a playing video does not have.
    // What a scene shows can always be aimed, as long as it stays there.
    const own = ownSceneAt(project, { time, panel, half });
    const moving = own
      ? (own.points?.length ?? 0) > 1
      : !!project[movementIn(project)]?.length;
    return (
      canReframe(project, { time, clip, panel, half }) && !(playing && moving)
    );
  }
  const movable = canMove(0) || canMove(1);
  const card = !cutaway && project.frameMode === "card" && cardPlace(project);
  const sideways = isWide(project.aspect);
  const divided =
    !project.demo &&
    (!cutaway || half) &&
    isShared(project, time) &&
    cornerView(project) === undefined;

  useWheel(layer, (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (project.demo || (cutaway && !half)) return;
    const panel = panelUnder(event);
    // As usual, all of the video is seen in this layout, however big that is.
    if (project.frameMode === "fit" && !ownSceneAt(project, { time, panel }))
      return;
    onStyle(zoomPicture(project, wheelZoom(event), panel, time));
  });
  /** The view that is pointed at. */
  function panelUnder(pointer: Pointer) {
    return panelAt(project, pointIn(layer.current!, pointer), time);
  }

  function drag(
    event: ReactPointerEvent<HTMLElement>,
    what: string,
    change: (by: Point, pointer: PointerEvent) => PictureDraft,
    /** What changes along with it, so that the preview is right already. */
    along: (changes: PictureDraft) => PictureDraft = () => ({}),
  ) {
    dragged.current = false;
    if (event.button !== 0 || !layer.current) return;
    event.stopPropagation();
    const box = layer.current.getBoundingClientRect();
    const from = { x: event.clientX, y: event.clientY };
    let changes: PictureDraft | null = null;
    const stop = () => {
      setGrabbed(null);
      setGuides({});
      onDraft(null);
    };
    followPointer(event, {
      move: (pointer) => {
        dragged.current = true;
        try {
          changes = change(
            {
              x: (pointer.clientX - from.x) / box.width,
              y: (pointer.clientY - from.y) / box.height,
            },
            pointer,
          );
        } catch (error) {
          // Only a full list of focus points can refuse another one.
          changes = null;
          if (error instanceof Error) onProblem(error.message);
          return;
        }
        setGrabbed(what);
        onDraft({ ...changes, ...along(changes) });
      },
      done: () => {
        stop();
        if (changes?.broll) onCutaways(changes.broll);
        else if (changes?.texts) written.onChange(changes.texts);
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
      setGuides({ y: placed.guide });
      return moveCard(start, placed.position);
    });
  }
  function grabPicture(event: ReactPointerEvent<HTMLElement>) {
    if (card) return grabCard(event, card);
    const panel = panelUnder(event);
    const start = project;
    drag(event, "picture", (by) => {
      if (!cutaway || (half && panel === videoPanel(start, time)))
        return canMove(panel)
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
  function grabDivider(event: ReactPointerEvent<HTMLElement>) {
    const start = project;
    const from = roomOf(start);
    drag(
      event,
      "divider",
      (by) => {
        const { room, snapped } = placeDivider(
          start,
          from + (sideways ? by.x : by.y) * 100,
        );
        const place = roomOf({ ...start, ...room });
        setGuides(snapped ? { [sideways ? "x" : "y"]: place } : {});
        return room;
      },
      (room) => aimAgain(start, { ...start, ...room }),
    );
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
      setGuides({ y: placed.guide });
      return { [setting]: placed.position };
    });
  }
  /** Drags one of the texts that somebody wrote, by itself or by a corner. */
  function grabWritten(
    event: ReactPointerEvent<HTMLElement>,
    { id, box, angle }: DrawnText,
    part: "whole" | "size" | "turn",
  ) {
    const texts = clip?.texts ?? [];
    const item = texts.find((other) => other.id === id);
    const area = layer.current?.getBoundingClientRect();
    if (!item || !area) return;
    const changed = (changes: Partial<TextOverlay>): PictureDraft => ({
      texts: texts.map((other) =>
        other.id === id ? { ...other, ...changes } : other,
      ),
    });
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const fromMiddle = ({
      clientX,
      clientY,
    }: ReactPointerEvent | PointerEvent) =>
      ({
        x: clientX - area.left - middle.x * area.width,
        y: clientY - area.top - middle.y * area.height,
      }) satisfies Point;
    const away = (pointer: ReactPointerEvent | PointerEvent) => {
      const { x, y } = fromMiddle(pointer);
      return Math.hypot(x, y);
    };
    const direction = (pointer: ReactPointerEvent | PointerEvent) => {
      const { x, y } = fromMiddle(pointer);
      return (Math.atan2(y, x) * 180) / Math.PI;
    };
    if (part === "size") {
      const first = Math.max(1, away(event));
      const most = largestSize(item.text);
      return drag(event, id, (by, pointer) => {
        const size = (item.size * away(pointer)) / first;
        const fitting = Math.max(TEXT_SIZE.min, Math.min(most, size));
        return changed({ size: Math.round(fitting * 10) / 10 });
      });
    }
    if (part === "turn") {
      const first = direction(event);
      return drag(event, id, (by, pointer) =>
        changed({ angle: steady(angle + direction(pointer) - first) }),
      );
    }
    const ratio = ASPECTS[project.aspect];
    const covered = turned(
      { width: box.width * ratio, height: box.height },
      angle,
    );
    const size = {
      width: (covered.width / ratio) * 100,
      height: covered.height * 100,
    };
    drag(event, id, (by) => {
      const to = { x: (middle.x + by.x) * 100, y: (middle.y + by.y) * 100 };
      const { guides, ...place } = placeAnywhere(to, size, project.aspect);
      setGuides(guides);
      return changed(place);
    });
  }
  // Acting on release would move a tap's click to whatever opens underneath.
  function click(event: MouseEvent, action: () => void) {
    event.stopPropagation();
    if (!dragged.current) action();
  }

  const movingText = grabbed && grabbed !== "picture" && grabbed !== "divider";
  /** Something between two views, wherever that is right now. */
  const between = (className: string) => ({
    className: `${className} ${sideways ? styles.sideways : ""} ${grabbed === "divider" ? styles.grabbed : ""}`,
    style: { [sideways ? "left" : "top"]: `${roomOf(project)}%` },
    onPointerDown: grabDivider,
    onClick: (event: MouseEvent) => event.stopPropagation(),
  });
  return (
    <div
      ref={layer}
      aria-hidden="true"
      className={`${styles.layer} ${movable || aimable || card ? styles.movable : ""} ${grabbed ? styles.dragging : ""}`}
      onPointerDown={grabPicture}
      onClick={(event) => click(event, () => onClick(event.detail < 2))}
      onDoubleClick={(event) => {
        // Texts that lie on the picture have something else to open.
        if (event.target !== event.currentTarget || cutaway) return;
        const point = pointIn(event.currentTarget, event);
        onDoubleClick({ point, panel: panelAt(project, point, time) });
      }}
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
      {divided && <div {...between(styles.divider)} />}
      {guides.y !== undefined && (
        <i className={styles.guide} style={{ top: `${guides.y}%` }} />
      )}
      {guides.x !== undefined && (
        <i className={styles.upright} style={{ left: `${guides.x}%` }} />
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
      {text.texts?.map((drawn) => (
        <div
          key={drawn.id}
          className={`${styles.text} ${styles.written} ${grabbed === drawn.id ? styles.grabbed : ""} ${written.opened === drawn.id ? styles.opened : ""}`}
          style={{
            ...boxStyle(drawn.box),
            transform: drawn.angle ? `rotate(${drawn.angle}deg)` : undefined,
          }}
          title="Text: drag to move, click to change"
          onPointerDown={(event) => grabWritten(event, drawn, "whole")}
          onClick={(event) => click(event, () => written.onOpen(drawn.id))}
          onDoubleClick={() => written.onWrite(drawn.id)}
        >
          <i
            className={styles.size}
            title="Drag to change the size"
            onPointerDown={(event) => grabWritten(event, drawn, "size")}
          />
          <i
            className={styles.turn}
            title="Drag to turn"
            onPointerDown={(event) => grabWritten(event, drawn, "turn")}
          />
        </div>
      ))}
      {divided && (
        <i {...between(styles.grip)} title="Drag to give one view more room" />
      )}
    </div>
  );
}

const boxStyle = ({ x, y, width, height }: OverlayBox): CSSProperties => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
  width: `${width * 100}%`,
  height: `${height * 100}%`,
});
