"use client";
import type { ReactNode } from "react";
import { ArrowLeftRight, Hand } from "lucide-react";
import { moveWithin, within } from "@/lib/pictures";
import {
  cornerView,
  PANEL_ZOOM,
  panelZoom,
  stopFollowing,
  waysToMove,
  zoomPanel,
} from "@/lib/reframe";
import { standingView } from "@/lib/split-view";
import { isWide, type Project, type VisualSettings } from "@/lib/types";
import { Slider } from "./controls";
import inspector from "./inspector.module.css";
import { PictureChoice } from "./picture-choice";

const PANELS = [0, 1] as const;
/** What each view is called, by where people see it. */
function namesOf(project: Project) {
  const small = cornerView(project);
  if (small !== undefined)
    return small ? ["Large view", "Small view"] : ["Small view", "Large view"];
  return isWide(project.aspect) ? ["Left", "Right"] : ["Top", "Bottom"];
}

/** Two views of the same video, which follow people or are aimed by hand. */
export function SplitControls({
  project,
  time,
  note,
  update,
  onSwap,
  zoom,
  children,
}: {
  project: Project;
  time: number;
  /** What these views belong to, where that is not obvious. */
  note?: string;
  update: (changes: Partial<VisualSettings>) => void;
  onSwap: () => void;
  /** The zoom that both views have. */
  zoom: ReactNode;
  /** A way to aim them without doing it by hand. */
  children: ReactNode;
}) {
  const follows = !!project.splitKeyframes?.length;
  const names = namesOf(project);
  const aims = [
    ["splitX", "splitY"],
    ["splitX2", "splitY2"],
  ] as const;
  const view = standingView(project);
  return (
    <>
      {children}
      <div className="divider" />
      {follows ? (
        <>
          {zoom}
          <p className="hint">
            {project.cameraAt === undefined
              ? "Both views keep to their people. If one of them is not quite right, drag it in the preview."
              : "The view of the camera keeps to whoever talks. If it is not quite right, drag it in the preview."}
          </p>
        </>
      ) : (
        <>
          <h4>Aim both views</h4>
          <p className="hint">
            Drag each view in the preview to aim it at its subject, or use these
            sliders.
          </p>
          {PANELS.map((panel) => {
            const [x, y] = aims[panel];
            const at = view[panel];
            const ways = waysToMove(project, { time, panel });
            return (
              <div key={panel}>
                {project.cameraAt !== undefined && (
                  <PictureChoice
                    label={`${names[panel]} shows`}
                    x={at.x}
                    onChange={(focus) => update({ [x]: focus.x, [y]: focus.y })}
                  />
                )}
                <Slider
                  label={`${names[panel]} left–right`}
                  value={within(project, at.x)}
                  min={0}
                  max={100}
                  disabled={!ways.x}
                  onChange={(value) =>
                    update({ [x]: moveWithin(project, at.x, () => value) })
                  }
                />
                <Slider
                  label={`${names[panel]} up–down`}
                  value={at.y}
                  min={0}
                  max={100}
                  disabled={!ways.y}
                  onChange={(value) => update({ [y]: value })}
                />
                <Slider
                  label={`${names[panel]} zoom`}
                  value={panelZoom(project, panel)}
                  {...PANEL_ZOOM}
                  step={5}
                  onChange={(value) => update(zoomPanel(project, panel, value))}
                />
              </div>
            );
          })}
        </>
      )}
      {note && <p className="hint">{note}</p>}
      <div className={inspector.links}>
        <button className="text-link" onClick={onSwap}>
          <ArrowLeftRight size={12} /> Swap the two views
        </button>
        {follows && (
          <button
            className="text-link"
            onClick={() => update(stopFollowing(project, time))}
          >
            <Hand size={12} /> Aim them by hand
          </button>
        )}
      </div>
    </>
  );
}
