"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { ArrowRightToLine, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { outputTimeAt } from "@/lib/cuts";
import { secondsOnScreen } from "@/lib/cutaways";
import { moveWithin, within } from "@/lib/pictures";
import {
  aimAt,
  aimOf,
  isCloser,
  resetScene,
  sceneZoom,
  waysToMove,
  zoomScene,
} from "@/lib/reframe";
import {
  LEAST_SCENE,
  sceneAt,
  stretchesOf,
  tidyScenes,
  type Stretch,
  type View,
} from "@/lib/scenes";
import { isLone, SCENE_ZOOM, type LoneScene } from "@/lib/split-view";
import { formatTime } from "@/lib/transcript";
import type { Clip, Project, VisualSettings } from "@/lib/types";
import { viewNames } from "@/lib/view-names";
import { Choice, Slider } from "./controls";
import { useShortcutHint } from "./shortcut-keys";
import type { SceneTools } from "./use-scenes";
import inspector from "./inspector.module.css";
import styles from "./scene-controls.module.css";

type Update = (changes: Partial<VisualSettings>) => void;

/** Everything that can be seen from the playhead on, in the order of its keys. */
export const viewChoices = (project: Project) =>
  [
    { value: "both", label: "Both", only: undefined },
    ...viewNames(project).map(({ name }, view) => ({
      value: view ? "second" : "first",
      label: name,
      only: view as View,
    })),
  ] as const;
/** What is seen for a while, in a few words. */
export function stretchName(project: Project, { index, only }: Stretch) {
  if (only === undefined) return "Both";
  const { name } = viewNames(project)[only];
  const scene = project.splitScenes?.[index!];
  return isLone(scene) && isCloser(project, scene) ? `${name}, closer` : name;
}

/**
 * When both views of a split screen are seen and when only one of them, with
 * the settings for whatever is seen at the playhead.
 */
export function SceneControls({
  project,
  clip,
  time,
  tools,
  updateFocus,
  updateStyle,
  background,
  follow,
  room,
  children,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  clip: Clip;
  time: number;
  tools: SceneTools;
  /** Aims what is seen. */
  updateFocus: Update;
  /** Follows the "All clips / This clip" choice. */
  updateStyle: Update;
  /** What is around a view that does not fill the frame. */
  background: ReactNode;
  /** A way to aim views without doing it by hand. */
  follow: ReactNode;
  /** How both views divide the frame. */
  room: ReactNode;
  /** Settings for both views. */
  children: ReactNode;
}) {
  const scene = sceneAt(project.splitScenes, time);
  const stretches = stretchesOf(project.splitScenes, clip);
  const changes = stretches.some(({ index }) => index !== undefined);
  const choices = viewChoices(project);
  return (
    <>
      <span className="field-label">Show from here on</span>
      <Choice
        label="Show from here on"
        value={choices.find(({ only }) => only === scene?.only)!.value}
        options={[...choices]}
        onChange={(value) =>
          tools.show(choices.find((choice) => choice.value === value)!.only)
        }
      />
      {changes ? (
        <>
          <Scenes {...{ project, clip, time, tools, stretches }} />
          <span className="field-label">Views change with a</span>
          <Choice
            label="Views change with a"
            value={project.splitChange ?? "glide"}
            options={[
              { value: "glide", label: "Glide" },
              { value: "cut", label: "Hard cut" },
            ]}
            onChange={(splitChange) => updateStyle({ splitChange })}
          />
        </>
      ) : (
        <p className="hint">
          It stays that way until the next change. You can switch while the clip
          plays, too: here, above the preview, or with the keys 1, 2 and 3.
        </p>
      )}
      <div className="divider" />
      {isLone(scene) ? (
        <>
          <LoneView
            {...{ project, clip, time, tools, scene, background }}
            update={updateFocus}
          />
          {/* Nobody has to be followed on a screen. */}
          {viewNames(project)[scene.only].name !== "Screen" && follow}
          <details className={inspector.details}>
            <summary>Room for both views</summary>
            {room}
          </details>
        </>
      ) : (
        <>
          {room}
          {children}
        </>
      )}
    </>
  );
}

/** What is seen when: to look at, to go there, and to take changes back. */
function Scenes({
  project,
  clip,
  time,
  tools,
  stretches,
}: {
  project: Project;
  clip: Clip;
  time: number;
  tools: SceneTools;
  stretches: readonly Stretch[];
}) {
  const list = useRef<HTMLOListElement>(null);
  const now = stretches.findIndex(
    ({ start, end }) => time >= start && time < end,
  );
  useEffect(() => {
    // Only the list moves. The panel stays where somebody has scrolled it.
    const box = list.current;
    const row = box?.children[now] as HTMLElement | undefined;
    if (!box || !row) return;
    const top = row.offsetTop - box.offsetTop;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (top + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = top + row.offsetHeight - box.clientHeight;
  }, [now]);
  return (
    <ol ref={list} className={styles.scenes} aria-label="What is seen when">
      {stretches.map((stretch, position) => {
        const name = stretchName(project, stretch);
        const start = formatTime(outputTimeAt(clip, stretch.start), true);
        const { index } = stretch;
        return (
          <li key={stretch.start} aria-current={position === now || undefined}>
            <button
              className={styles.scene}
              onClick={() => tools.open(stretch)}
            >
              <span>{start}</span>
              <strong>{name}</strong>
              <small>{secondsOnScreen(clip, stretch).toFixed(1)} s</small>
            </button>
            {index !== undefined && (
              <button
                className="icon-button"
                aria-label={`Remove the change at ${start}`}
                title="Remove this change"
                onClick={() => tools.remove(index)}
              >
                <X size={14} />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** How the only view looks for as long as this scene lasts. */
function LoneView({
  project,
  clip,
  time,
  tools,
  scene,
  background,
  update,
}: {
  project: Project;
  clip: Clip;
  time: number;
  tools: SceneTools;
  scene: LoneScene;
  background: ReactNode;
  update: Update;
}) {
  const hint = useShortcutHint();
  const { phrase } = viewNames(project)[scene.only];
  const { zoom, least } = sceneZoom(project, scene);
  const moment = { time, clip };
  const { x, y } = aimOf(project, moment);
  const ways = waysToMove(project, moment);
  const closer = isCloser(project, scene);
  const aimed = !!scene.points?.length && !scene.follows;
  const all = least < 100 && zoom <= least;
  return (
    <>
      <h4>Only {phrase}</h4>
      <p className="hint">
        {scene.follows
          ? "It keeps to whoever talks. If it is not quite right, drag it in the preview."
          : ways.x || ways.y
            ? "Drag it in the preview to aim it."
            : "All of it is seen. Zoom in to show a part of it."}
      </p>
      <button
        className="button secondary full"
        title={hint(
          closer ? "Look as usual again" : "Look closer from the playhead on",
          "show-closer",
        )}
        onClick={tools.zoom}
      >
        {closer ? (
          <ZoomOut size={15} aria-hidden="true" />
        ) : (
          <ZoomIn size={15} aria-hidden="true" />
        )}
        {closer ? "Zoom out from here on" : "Zoom in from here on"}
      </button>
      <Slider
        label="Zoom"
        value={zoom}
        min={least}
        max={SCENE_ZOOM.max}
        text={all ? "All of it" : undefined}
        onChange={(value) => update(zoomScene(project, scene, value))}
      />
      {least < 100 && (
        <div className={styles.sizes}>
          <Choice
            label="Size of the only view"
            value={all ? "all" : zoom === 100 ? "fill" : "own"}
            options={[
              { value: "all", label: "All of it" },
              { value: "fill", label: "Fill the frame" },
            ]}
            onChange={(size) =>
              update(zoomScene(project, scene, size === "all" ? 0 : 100))
            }
          />
        </div>
      )}
      {ways.x && !scene.follows && (
        <Slider
          label="Left–right"
          value={within(project, x)}
          min={0}
          max={100}
          onChange={(value) =>
            update(
              aimAt(project, moment, {
                x: moveWithin(project, x, () => value),
                y,
              }),
            )
          }
        />
      )}
      {ways.y && !scene.follows && (
        <Slider
          label="Up–down"
          value={y}
          min={0}
          max={100}
          onChange={(value) => update(aimAt(project, moment, { x, y: value }))}
        />
      )}
      <div className={inspector.links}>
        {(scene.zoom !== undefined || aimed) && (
          <button
            className="text-link"
            onClick={() =>
              update({
                splitScenes: tidyScenes(
                  resetScene(project, scene).splitScenes!,
                ),
              })
            }
          >
            <RotateCcw size={12} /> Back to its usual view
          </button>
        )}
        {time - scene.time >= LEAST_SCENE && (
          <button
            className="text-link"
            onClick={() => tools.beginHere(project.splitScenes!.indexOf(scene))}
          >
            <ArrowRightToLine size={12} /> Begin at the playhead
          </button>
        )}
      </div>
      {zoom < 100 && background}
    </>
  );
}
