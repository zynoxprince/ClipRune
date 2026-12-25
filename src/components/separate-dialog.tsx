"use client";
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { nameAdded } from "@/lib/added-sound";
import {
  isReady,
  isWorking,
  type PlacedItem,
  type ReadyItem,
  type SeparateState,
} from "@/lib/separate-session";
import { describeRest } from "@/lib/separate-sound";
import { sourceView } from "@/lib/source-view";
import { describeProgress } from "@/lib/time-left";
import { sourceWord, type Project } from "@/lib/types";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import type { Drops } from "./join-list";
import { Picture, Transport, type Screen } from "./player";
import {
  limitsOf,
  NoRecordings,
  RecordingInput,
  SeparateList,
} from "./separate-list";
import { SeparateSettings } from "./separate-settings";
import { SeparateStrip, StripZoom, useStripView } from "./separate-strip";
import { useJob } from "./use-job";
import { useLastWarning } from "./use-last-warning";
import { usePlainPlayback } from "./use-playback";
import { useSeparateSound } from "./use-separate-sound";
import { useWakeLock } from "./use-wake-lock";
import { useWorkTitle } from "./use-work-title";
import { WorkProgress } from "./work-progress";
import player from "./player.module.css";
import styles from "./separate-dialog.module.css";

/** So close to its end, somebody wants to see it from the beginning. */
const NEARLY = 0.05;

/** Gives a video the sound of something else that was on at the same time. */
export function SeparateDialog({
  project,
  media,
  files,
  screen,
  drops,
  busy,
  onAdd,
  onClose,
}: {
  project: Project;
  media: Blob;
  /** What somebody has chosen before they came here. */
  files: readonly File[];
  screen: Screen;
  drops: Drops;
  /** The project is on its way to have it. */
  busy: boolean;
  /** Resolves to whether the project has it now. Rejects if there is no room. */
  onAdd: (written: Blob) => Promise<boolean>;
  onClose: () => void;
}) {
  const { duration: seconds } = project;
  const { playback } = screen;
  const { playing, time, seek, stop, toggle, playFrom } = playback;
  const word = sourceWord(project);
  const sound = useSeparateSound(project, media, files, playback);
  const { session, placed, left, wishes, change, isHeard } = sound;
  const { items, own } = sound.state;
  const { progress, failure, run, cancel } = useJob();
  const [problem, setProblem] = useState("");
  const working = !!progress || busy;
  const isExamining = items.some(isWorking);
  usePlainPlayback(playback, isHeard);
  const view = useStripView(seconds, Math.min(time, seconds));
  const seen = useMemo(() => sourceView(project), [project]);

  const input = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  // There is nothing else to do here at first. The click that has brought
  // somebody here still counts for the browser.
  const [asks] = useState(!files.length);
  useEffect(() => {
    if (asks) input.current?.click();
  }, [asks]);
  useImperativeHandle(drops.ref, () => (files) => {
    if (!working) session.add(files);
  });

  function place(item: ReadyItem, begins: number | undefined) {
    const { min, max } = limitsOf(item, seconds);
    const rounded = begins && Math.round(begins * 100) / 100;
    session.place(item.id, rounded && Math.min(max, Math.max(min, rounded)));
  }
  const readyItem = (id: string) =>
    items.filter(isReady).find((item) => item.id === id);
  function press() {
    sound.awaken();
    if (playing) toggle();
    else playFrom(time > seconds - NEARLY ? 0 : time, seconds);
  }
  async function add() {
    stop();
    setProblem("");
    const written = await run(async (options) => {
      const { separateSource } = await import("@/lib/separate-source");
      return separateSource(project, placed, left, media, options);
    });
    if (!written) return;
    try {
      if (await onAdd(written)) onClose();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }
  function close() {
    if (progress) cancel();
    else if (!busy) onClose();
  }
  useWakeLock(isExamining || working);
  useWorkTitle(
    progress && `${Math.round(progress.share * 100)}% Adding the new sound`,
  );
  useLastWarning(() => working);

  const trouble = failure || problem;
  return (
    <Dialog title="Use a separate recording" wide onClose={close}>
      <RecordingInput ref={input} onFiles={session.add} />
      {items.length === 0 ? (
        <NoRecordings word={word} dragging={drops.hovering} onChoose={choose} />
      ) : (
        <>
          <div
            className={`${player.work} ${drops.hovering ? player.hovering : ""}`}
          >
            <Picture project={seen} screen={screen} />
            <div className={player.player}>
              <SeparateStrip
                label={`Position in the ${word}`}
                seconds={seconds}
                view={view.view}
                own={own}
                placed={placed}
                left={left}
                time={Math.min(time, seconds)}
                resting={working}
                beginOf={(id) => readyItem(id)?.begins}
                onSeek={seek}
                onMove={(id, begins) => {
                  const item = readyItem(id);
                  if (item) place(item, begins);
                }}
              />
              <Transport
                className={styles.controls}
                playing={playing}
                time={Math.min(time, seconds)}
                duration={seconds}
                disabled={working}
                onToggle={press}
              >
                {placed.length > 0 && (
                  <div className={styles.compare}>
                    <Choice
                      label="What you hear"
                      value={sound.hearing}
                      disabled={working}
                      options={[
                        { value: "new", label: "New sound" },
                        { value: "own", label: "As it was" },
                      ]}
                      onChange={sound.listenTo}
                    />
                  </div>
                )}
                <StripZoom {...view} />
              </Transport>
              {sound.problem ? (
                <p className={`${player.news} error-text`} role="alert">
                  Nobody can hear the new sound here. {sound.problem}
                </p>
              ) : (
                <p className={player.news}>
                  {drops.hovering
                    ? "Drop your recordings here."
                    : adviceFor(sound.state, placed, project)}
                </p>
              )}
            </div>
            <SeparateList
              items={items}
              own={own}
              placed={placed}
              seconds={seconds}
              word={word}
              disabled={working}
              onPlace={place}
              onRemove={session.remove}
              onChoose={choose}
            />
            {placed.length > 0 && (
              <SeparateSettings
                wishes={wishes}
                change={change}
                isMono={placed.every(({ isMono }) => isMono)}
                several={placed.length > 1}
                isSilent={own.stage === "silent"}
                hasPicture={!project.audioOnly}
                added={nameAdded(project)}
                disabled={working}
              />
            )}
          </div>
          <div className="dialog-footer">
            {trouble && (
              <p className="error-text" role="alert">
                {trouble}
              </p>
            )}
            {progress && (
              <WorkProgress share={progress.share}>
                <span>
                  Putting the new sound into the {word}…{" "}
                  {describeProgress(progress)}
                </span>
              </WorkProgress>
            )}
            <div className="dialog-actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={close}
              >
                Cancel
              </button>
              <button
                className="button primary"
                disabled={!placed.length || isExamining || working}
                onClick={() => void add()}
              >
                {busy ? "Saving it on this device…" : "Use this sound"}
              </button>
            </div>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** What somebody can do next, or what ClipRune does without them. */
function adviceFor(
  { items, own }: SeparateState,
  placed: readonly PlacedItem[],
  project: Pick<Project, "audioOnly" | "duration">,
): string | undefined {
  const word = sourceWord(project);
  const isSilent = own.stage === "silent";
  if (items.some((item) => isReady(item) && item.begins !== undefined)) {
    if (own.stage === "heard")
      return "Drag the recording to where it belongs. Look closer, and compare both waves.";
    const reason = isSilent
      ? `This ${word} has no sound`
      : `ClipRune cannot read the sound of this ${word}`;
    const landmark = project.audioOnly
      ? "a loud moment in both of them helps"
      : "a clap that is seen and heard helps";
    return `${reason} to compare a recording with. Drag it to where it belongs: ${landmark}.`;
  }
  if (placed.length)
    return (
      describeRest(placed, project.duration, isSilent) ??
      "Press play, and switch between both sounds to compare them."
    );
  if (items.some(isWorking))
    return "ClipRune listens to both sounds to find out where they go together.";
  if (items.some(isReady)) return "Place it by hand, or try another recording.";
}
