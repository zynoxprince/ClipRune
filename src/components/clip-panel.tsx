"use client";
import { useMemo, type ComponentProps } from "react";
import { FileText, Scissors, TableOfContents } from "lucide-react";
import { isDrawn, type Project } from "@/lib/types";
import { ChapterPanel } from "./chapter-panel";
import { ClipList, type ClipActions } from "./clip-list";
import { FollowStatus, type ClipSearchStatus } from "./follow-status";
import { TranscriptPanel } from "./transcript-panel";
import { useProjectCover } from "./project-cover";
import { MAX_STILLS, stillTime, useSourceStills } from "./use-source-stills";

export type ClipPanelTab = "clips" | "transcript" | "chapters";

type Shared = "project" | "time" | "playing";

/** What to edit: the clips of a project, its words, or what they are about. */
export function ClipPanel({
  project,
  sourceUrl,
  tab,
  onTab,
  selectedId,
  time,
  playing,
  busy,
  canFind,
  polishing,
  awaited,
  search,
  clipActions,
  transcript,
  chapters,
}: {
  project: Project;
  sourceUrl?: string;
  tab: ClipPanelTab;
  onTab: (tab: ClipPanelTab) => void;
  selectedId: string | null;
  time: number;
  playing: boolean;
  /** Something else needs the video or the processor right now. */
  busy: boolean;
  /** There are captions to search, or a video to get them from. */
  canFind: boolean;
  /** What has to happen before clips can be polished, while it does. */
  polishing?: string;
  /** Clips are looked for as soon as the captions are there. */
  awaited: boolean;
  /** Faces are looked for in the background. */
  search?: ClipSearchStatus;
  clipActions: ClipActions;
  transcript: Omit<ComponentProps<typeof TranscriptPanel>, Shared>;
  chapters: Omit<ComponentProps<typeof ChapterPanel>, Shared>;
}) {
  const { clips, duration } = project;
  const moments = useMemo(
    () =>
      clips.length
        ? clips.slice(0, MAX_STILLS).map(stillTime)
        : [stillTime({ start: 0, end: duration })],
    [clips, duration],
  );
  const stills = useSourceStills(
    isDrawn(project) ? undefined : sourceUrl,
    moments,
    playing || busy,
  );
  useProjectCover(project, moments[0], stills.get(moments[0]));
  return (
    <section className="content-panel" aria-label="Clips and transcript">
      <div className="panel-tabs">
        <button
          className={tab === "clips" ? "active" : ""}
          aria-pressed={tab === "clips"}
          onClick={() => onTab("clips")}
        >
          <Scissors size={15} aria-hidden="true" />
          Clips <span>{clips.length}</span>
        </button>
        <button
          className={tab === "transcript" ? "active" : ""}
          aria-pressed={tab === "transcript"}
          onClick={() => onTab("transcript")}
        >
          <FileText size={15} aria-hidden="true" />
          Transcript
        </button>
        <button
          className={tab === "chapters" ? "active" : ""}
          aria-pressed={tab === "chapters"}
          onClick={() => onTab("chapters")}
        >
          <TableOfContents size={15} aria-hidden="true" />
          Chapters
        </button>
      </div>
      {tab === "clips" ? (
        <ClipList
          project={project}
          selectedId={selectedId}
          stills={stills}
          canFind={canFind}
          polishing={polishing}
          awaited={awaited}
          search={search && <FollowStatus {...search} />}
          actions={clipActions}
        />
      ) : tab === "transcript" ? (
        <TranscriptPanel
          project={project}
          time={time}
          playing={playing}
          {...transcript}
        />
      ) : (
        <ChapterPanel
          project={project}
          time={time}
          playing={playing}
          {...chapters}
        />
      )}
    </section>
  );
}
