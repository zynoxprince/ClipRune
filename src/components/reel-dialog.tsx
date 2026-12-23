"use client";
import { useMemo, useState } from "react";
import { Film } from "lucide-react";
import { outputDuration } from "@/lib/cuts";
import { maxExportSeconds } from "@/lib/export-settings";
import {
  isReel,
  planReel,
  reelSeconds,
  reelSpeed,
  type ReelPart,
} from "@/lib/highlight-reel";
import { formatTime } from "@/lib/transcript";
import { betweenIn, type Between } from "@/lib/transitions";
import type { Project } from "@/lib/types";
import { BetweenChoice } from "./between-choice";
import { Choice } from "./controls";
import { Dialog } from "./dialog";

type Portion = "whole" | "lines";
const PORTIONS: { value: Portion; label: string }[] = [
  { value: "whole", label: "Whole clips" },
  { value: "lines", label: "Strongest lines" },
];
const LENGTHS = ["30", "60", "90"] as const;
/** Whole clips make a reel up to this long; otherwise only the best is taken. */
const COMFORTABLE_SECONDS = 180;
const LONGEST_SECONDS = maxExportSeconds(720);

/** Turns several clips into one video, without changing them. */
export function ReelDialog({
  project,
  onMake,
  onClose,
}: {
  project: Project;
  /** Tells what stands in the way, if anything does. */
  onMake: (parts: ReelPart[], between: Between) => string | undefined;
  onClose: () => void;
}) {
  const { clips, cues, parts: videos } = project;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(clips.filter((clip) => !isReel(clip)).map(({ id }) => id)),
  );
  const [portion, setPortion] = useState<Portion>(() =>
    cues.length &&
    reelSeconds(
      planReel(
        project,
        clips.filter((clip) => !isReel(clip)),
      ),
    ) > COMFORTABLE_SECONDS
      ? "lines"
      : "whole",
  );
  const [length, setLength] = useState<(typeof LENGTHS)[number]>("60");
  const [between, setBetween] = useState<Between>(() => ({
    ...betweenIn(project),
    transition: project.transition ?? "fade",
  }));
  const [refusal, setRefusal] = useState("");
  const lines = portion === "lines" && cues.length > 0;
  const parts = useMemo(
    () =>
      planReel(
        { cues, parts: videos },
        clips.filter(({ id }) => chosen.has(id)),
        lines ? Number(length) : undefined,
      ),
    [cues, videos, clips, chosen, lines, length],
  );
  const taken = new Map(parts.map((part) => [part.clip.id, part]));
  const seconds = reelSeconds(parts);
  const lengthOf = (part: ReelPart) =>
    `${Math.round(part.seconds / reelSpeed(parts))} s`;
  const tooLong = seconds > LONGEST_SECONDS;
  // All of a single clip would only be a copy of it.
  const enough = parts.length > (lines ? 0 : 1);
  const problem = tooLong
    ? `A reel can be up to ${LONGEST_SECONDS / 60} minutes long. Leave some clips out${cues.length ? ", or take only their strongest lines" : ""}.`
    : refusal;
  return (
    <Dialog title="Make a highlight reel" onClose={onClose}>
      <p className="muted">
        One video with the best of your clips, in the order it happened. It
        becomes a new clip, and the others stay as they are.
      </p>
      <span className="field-label">What goes in</span>
      <Choice
        label="What goes in"
        value={lines ? "lines" : "whole"}
        options={cues.length ? PORTIONS : PORTIONS.slice(0, 1)}
        onChange={setPortion}
      />
      {lines && (
        <>
          <span className="field-label">Length of the reel</span>
          <Choice
            label="Length of the reel"
            value={length}
            options={LENGTHS.map((value) => ({
              value,
              label: `Up to ${value} s`,
            }))}
            onChange={setLength}
          />
        </>
      )}
      <span className="field-label">Between moments</span>
      <BetweenChoice
        label="Between moments"
        value={between}
        onChange={(changes) => setBetween({ ...between, ...changes })}
      />
      <div className="batch-list" role="group" aria-label="Clips for the reel">
        {clips.map((clip) => {
          const part = taken.get(clip.id);
          return (
            <div key={clip.id} className="batch-item">
              <label>
                <input
                  type="checkbox"
                  checked={chosen.has(clip.id)}
                  onChange={(event) => {
                    const next = new Set(chosen);
                    if (event.target.checked) next.add(clip.id);
                    else next.delete(clip.id);
                    setChosen(next);
                  }}
                />
                <span>
                  <strong>{clip.title}</strong>
                  <small>
                    {!chosen.has(clip.id)
                      ? `${formatTime(clip.start)} – ${formatTime(clip.end)} · ${Math.round(outputDuration(clip))} s`
                      : !part
                        ? "No time left for this one"
                        : part.line
                          ? `${lengthOf(part)} · “${part.line}”`
                          : `${formatTime(part.ranges[0].start)} · ${lengthOf(part)}`}
                  </small>
                </span>
              </label>
            </div>
          );
        })}
      </div>
      <div className="dialog-footer">
        {problem ? (
          <p role="alert" className="error-text">
            {problem}
          </p>
        ) : (
          <p className="hint">
            {enough
              ? `${parts.length} moment${parts.length === 1 ? "" : "s"} · ${formatTime(seconds)}`
              : `Choose ${lines ? "at least one clip" : "two clips or more"} to put together.`}
          </p>
        )}
        <button
          className="button primary full"
          disabled={!enough || tooLong}
          onClick={() => setRefusal(onMake(parts, between) ?? "")}
        >
          <Film size={17} /> Make the reel
        </button>
      </div>
    </Dialog>
  );
}
