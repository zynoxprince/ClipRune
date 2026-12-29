"use client";
import { useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Check,
  Clapperboard,
  Film,
  LoaderCircle,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Video,
  WandSparkles,
  WifiOff,
} from "lucide-react";
import { RECORDED_FILES } from "@/lib/dropped-file";
import { formatTime } from "@/lib/transcript";
import type { Project } from "@/lib/types";
import { AppMenu } from "./app-menu";
import { CommandButton } from "./command-palette";
import { ProjectCover, useCovers } from "./project-cover";
import type { StudioDialog } from "./studio-commands";
import { useOffline } from "./use-device";
import { useUnusedRecordings } from "./use-recordings";

/** Ways to begin. */
type Start = {
  /** Lets somebody choose a file, without a dialog in between. */
  onChoose: () => void;
  onRecord: () => void;
  onDemo: () => void;
  /** A file is on its way into a project. */
  busy: boolean;
};

export function Dashboard({
  projects,
  ready,
  busy,
  covered,
  onFiles,
  onDialog,
  onDemo,
  onOpen,
  onDelete,
}: {
  projects: Project[];
  ready: boolean;
  busy: boolean;
  /** A dialog is open, which has a place for files of its own. */
  covered: boolean;
  onFiles: (files: File[]) => void;
  onDialog: (dialog: StudioDialog | "palette" | "shortcuts") => void;
  onDemo: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const files = useRef<HTMLInputElement>(null);
  const offline = useOffline();
  const start: Start = {
    onChoose: () => files.current?.click(),
    onRecord: () => onDialog("record"),
    onDemo,
    busy,
  };
  return (
    <>
      <header className="topbar">
        <Brand />
        <div className="top-actions">
          <CommandButton onClick={() => onDialog("palette")} />
          {offline && (
            <button
              className="local-badge"
              aria-label="Working offline"
              title="Working offline"
              onClick={() => onDialog("offline")}
            >
              <WifiOff size={15} aria-hidden="true" />
              <span>Working offline</span>
            </button>
          )}
          <AppMenu onOpen={onDialog} />
          {projects.length > 0 && (
            <button
              className="button primary compact"
              aria-label="New project"
              onClick={() => onDialog("import")}
            >
              <Plus size={17} aria-hidden="true" /> <span>New project</span>
            </button>
          )}
        </div>
      </header>
      <div className="dashboard">
        {!covered && (
          <input
            ref={files}
            type="file"
            multiple
            accept={RECORDED_FILES}
            className="sr-only"
            tabIndex={-1}
            aria-label="Upload video"
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])];
              // Choosing the same file again has to count as well.
              event.target.value = "";
              if (chosen.length) onFiles(chosen);
            }}
          />
        )}
        <UnusedNotice onLook={start.onRecord} />
        {!ready ? (
          <div className="empty-state">
            <LoaderCircle className="spin" /> Loading your studio…
          </div>
        ) : projects.length ? (
          <Projects
            projects={projects}
            start={start}
            onOpen={onOpen}
            onDelete={onDelete}
          />
        ) : (
          <>
            <Hero {...start} onOther={() => onDialog("import")} />
            <Workflow />
          </>
        )}
      </div>
    </>
  );
}

function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>
        cliprune<span className="brand-dot">.</span>
      </span>
    </span>
  );
}

/** A recording that is in no project would be forgotten here. */
function UnusedNotice({ onLook }: { onLook: () => void }) {
  const { length } = useUnusedRecordings();
  if (!length) return null;
  return (
    <div className="notice">
      <Video size={17} aria-hidden="true" />
      <p>
        {length === 1
          ? "Something you recorded is not in a project yet."
          : `${length} recordings are not in a project yet.`}{" "}
        <button className="text-link" onClick={onLook}>
          Have a look
        </button>
      </p>
    </div>
  );
}

function Projects({
  projects,
  start,
  onOpen,
  onDelete,
}: {
  projects: Project[];
  start: Start;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const covers = useCovers(projects);
  const query = search.trim().toLowerCase();
  const shown = projects.filter((project) =>
    project.name.toLowerCase().includes(query),
  );
  return (
    <section>
      <div className="page-heading">
        <h1>Your projects</h1>
        <div className="search-box">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label="Search projects"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search projects…"
          />
        </div>
      </div>
      <div className="project-grid">
        {!query && <NewCard {...start} />}
        {shown.map((project) => (
          <ProjectCard
            key={project.id}
            project={project}
            cover={covers.get(project.id)}
            tone={projects.indexOf(project) % 3}
            onOpen={() => onOpen(project.id)}
            onDelete={() => onDelete(project.id)}
          />
        ))}
      </div>
      {!shown.length && (
        <p className="muted">No projects match “{search.trim()}”.</p>
      )}
    </section>
  );
}

/** The next project has the first place among all the others. */
function NewCard({ busy, onChoose, onRecord, onDemo }: Start) {
  return (
    <div className="new-card">
      <button className="new-card-files" disabled={busy} onClick={onChoose}>
        {busy ? (
          <LoaderCircle size={22} className="spin" aria-hidden="true" />
        ) : (
          <Upload size={22} aria-hidden="true" />
        )}
        <strong>{busy ? "Getting your file ready…" : "Import a video"}</strong>
      </button>
      <p>or a podcast. You can drop it anywhere.</p>
      <div>
        <button className="text-link" disabled={busy} onClick={onRecord}>
          Record something
        </button>
        <button className="text-link" disabled={busy} onClick={onDemo}>
          Explore a sample
        </button>
      </div>
    </div>
  );
}

function ProjectCard({
  project,
  cover,
  tone,
  onOpen,
  onDelete,
}: {
  project: Project;
  cover?: Blob;
  /** Varies the color of projects that have no picture yet. */
  tone: number;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const { name, clips, duration, demo, updatedAt } = project;
  return (
    <article className="project-card">
      <button
        className={`project-thumbnail thumb-${tone}`}
        onClick={onOpen}
        aria-label={`Open ${name}`}
      >
        <span className="thumbnail-glyph">
          <Film size={34} />
        </span>
        {cover && <ProjectCover image={cover} />}
        {demo && <span className="thumbnail-label">Sample</span>}
        <span className="project-duration">{formatTime(duration)}</span>
      </button>
      <div className="project-details">
        <button onClick={onOpen} title={name}>
          <h2>{name}</h2>
        </button>
        <div>
          <span>
            {clips.length} {clips.length === 1 ? "clip" : "clips"} ·{" "}
            {new Date(updatedAt).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
            })}
          </span>
          <button
            className="icon-button"
            aria-label={`Delete ${name}`}
            title="Delete this project"
            onClick={onDelete}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </article>
  );
}

function Hero({
  busy,
  onChoose,
  onRecord,
  onDemo,
  onOther,
}: Start & {
  /** For links and files of projects, which need a few words. */
  onOther: () => void;
}) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <h1>
          Long story.
          <br />
          <em>Short-form magic.</em>
        </h1>
        <p>
          Turn long videos and podcasts into captioned short clips, right in
          your browser.
        </p>
        <div className="button-row">
          <button className="button primary" disabled={busy} onClick={onChoose}>
            {busy ? (
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
            ) : (
              <Upload size={16} aria-hidden="true" />
            )}{" "}
            {busy ? "Getting your file ready…" : "Import a video"}
          </button>
          <button
            className="button hero-secondary"
            disabled={busy}
            onClick={onRecord}
          >
            <Video size={16} aria-hidden="true" /> Record something
          </button>
          <button
            className="button hero-secondary"
            disabled={busy}
            onClick={onDemo}
          >
            <Play size={15} aria-hidden="true" /> Explore a sample
          </button>
        </div>
        <p className="hero-other">
          Or drop a file anywhere on this page. You can also{" "}
          <button disabled={busy} onClick={onOther}>
            use a link or a project file
          </button>
          .
        </p>
        <div className="hero-footnote">
          {[
            "Stays on your device",
            "No watermarks",
            "No account or AI key needed",
          ].map((promise) => (
            <span key={promise}>
              <Check size={13} aria-hidden="true" /> {promise}
            </span>
          ))}
        </div>
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="orbit" />
        <div className="orbit orbit-two" />
        <div className="art-card art-back">
          <div className="art-landscape" />
          <span>THE BIGGER PICTURE</span>
          <div className="art-wave" />
        </div>
        <div className="art-card art-front">
          <div className="abstract-sun" />
          <div className="abstract-hill hill-one" />
          <div className="abstract-hill hill-two" />
          <div className="art-time">00:24</div>
          <div className="art-caption">
            MAKE
            <br />
            <mark>YOUR MOVE.</mark>
          </div>
          <div className="art-bottom">
            <span />
            <span />
            <span />
          </div>
        </div>
        <div className="floating-label label-bottom">
          <Sparkles size={13} /> One great moment found
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { Icon: Upload, text: "Bring your video" },
  { Icon: WandSparkles, text: "Find the best moments" },
  { Icon: Clapperboard, text: "Make them yours" },
  { Icon: ArrowDownToLine, text: "Export and post" },
];
function Workflow() {
  return (
    <section className="workflow-strip" aria-label="How it works">
      {STEPS.flatMap(({ Icon, text }, index) => [
        index > 0 && (
          <ArrowRight key={`to-${text}`} size={15} aria-hidden="true" />
        ),
        <div key={text}>
          <Icon size={17} aria-hidden="true" />
          <p>{text}</p>
        </div>,
      ])}
    </section>
  );
}
