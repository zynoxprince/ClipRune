"use client";
import {
  cornerRoom,
  cornerView,
  divideAt,
  frameSize,
  HALVES,
  roomOf,
  WIDE_FIRST,
  WIDE_SECOND,
} from "@/lib/reframe";
import {
  LEAST_ROOM,
  SMALL_PANEL,
  usualCorner,
  type SplitRoom,
} from "@/lib/split-panels";
import { isWide, type Project, type VisualSettings } from "@/lib/types";
import { Choice, CornerField, Slider } from "./controls";
import styles from "./framing-controls.module.css";

type Arrangement = {
  id: "halves" | "wideFirst" | "wideSecond" | "corner";
  label: string;
  room: SplitRoom;
};

/** How the two views of a split screen divide the frame. */
export function SplitRoomControls({
  project,
  update,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const wide = isWide(project.aspect);
  const small = cornerView(project);
  const { splitShape = 0, splitShape2 = 0 } = project;
  const arrangements: Arrangement[] = [
    { id: "halves", label: "Two halves", room: HALVES },
    // In a wide frame, something wide leaves no room beside it.
    ...(wide
      ? []
      : ([
          { id: "wideFirst", label: "Wide on top", room: WIDE_FIRST },
          { id: "wideSecond", label: "Wide below", room: WIDE_SECOND },
        ] as const)),
    { id: "corner", label: "In a corner", room: cornerRoom(project) },
  ];
  const chosen = ({ id, room }: Arrangement) =>
    id === "corner"
      ? small !== undefined
      : small === undefined &&
        room.splitShape === splitShape &&
        room.splitShape2 === splitShape2;
  const { width, height } = frameSize(project);
  return (
    <>
      <span className="field-label">Room for each view</span>
      <div
        className={`${styles.layouts} ${wide ? styles.wide : ""}`}
        role="group"
        aria-label="Room for each view"
      >
        {arrangements.map((arrangement) => (
          <button
            key={arrangement.id}
            aria-pressed={chosen(arrangement)}
            onClick={() => update(arrangement.room)}
          >
            <i className={styles[arrangement.id]} aria-hidden="true" />
            {arrangement.label}
          </button>
        ))}
      </div>
      {small === undefined ? (
        <Slider
          label={`Room for the ${wide ? "left" : "top"} view`}
          value={roomOf(project)}
          min={LEAST_ROOM}
          max={100 - LEAST_ROOM}
          onChange={(value) => update(divideAt(project, value))}
        />
      ) : (
        <>
          <CornerField
            label="Corner of the small view"
            value={project.splitCorner ?? usualCorner(width, height)}
            onChange={(splitCorner) => update({ splitCorner })}
          />
          <Slider
            label="Size of the small view"
            value={project.splitCornerSize ?? SMALL_PANEL.size}
            min={SMALL_PANEL.min}
            max={SMALL_PANEL.max}
            onChange={(splitCornerSize) => update({ splitCornerSize })}
          />
          <Choice
            label="Shape of the small view"
            value={project.splitCornerShape ?? "square"}
            options={[
              { value: "square", label: "Square" },
              { value: "circle", label: "Circle" },
            ]}
            onChange={(splitCornerShape) => update({ splitCornerShape })}
          />
        </>
      )}
    </>
  );
}
