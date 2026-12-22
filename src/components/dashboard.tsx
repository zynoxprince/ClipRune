"use client";
import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clapperboard,
  Film,
  LoaderCircle,
  MonitorDown,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Video,
  WandSparkles,
} from "lucide-react";
import { formatTime } from "@/lib/transcript";
import type { Project } from "@/lib/types";
import { ProjectCover, useCovers } from "./project-cover";
import { useUnusedRecordings } from "./use-recordings";

/** Ways to begin. */
type Start = {
  onImport: () => void;
  onRecord: () => void;
  onDemo: () => void;
};

export function Dashboard({
  projects,
  ready,
  onImport,
  onRecord,
  onHelp,
  onOffline,
  onDemo,
  onOpen,
  onDelete,
}: {
  projects: Project[];
  ready: boolean;
  onHelp: () => void;
  onOffline: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
} & Start) {
  const start = { onImport, onRecord, onDemo };
  return (
    <div className="dashboard">
      <div className="page-heading">
        <div>
          <div className="eyebrow">LESS EDITING. MORE CREATING.</div>
          <h1>
            Big ideas. <span>Small clips.</span>
          </h1>
          <p>Your best moments are already in there. Let’s find them.</p>
        </div>
        <button className="button primary" onClick={onImport}>
          <Plus size={18} /> New project
        </button>
      </div>
      <UnusedNotice onLook={onRecord} />
      {!ready ? (
        <div className="empty-state">
          <LoaderCircle className="spin" /> Loading your studio…
        </div>
      ) : projects.length ? (
        <>
          <QuickStart {...start} />
          <Projects projects={projects} onOpen={onOpen} onDelete={onDelete} />
        </>
      ) : (
        <>
          <Hero {...start} />
          <Workflow />
        </>
      )}
      <footer className="dashboard-footer">
        <span>Built for creators. Owned by everyone.</span>
        <div>
          <button className="text-link" onClick={onOffline}>
            Install or use offline <MonitorDown size={13} />
          </button>
          <button className="text-link" onClick={onHelp}>
            Meet your new workflow <ArrowUpRight size={13} />
          </button>
        </div>
      </footer>
    </div>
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

function StartButtons({ onImport, onRecord, onDemo }: Start) {
  return (
    <div className="button-row">
      <button className="button primary" onClick={onImport}>
        <Upload size={16} /> Import a video
      </button>
      <button className="button hero-secondary" onClick={onRecord}>
        <Video size={16} /> Record something
      </button>
      <button className="button hero-secondary" onClick={onDemo}>
        <Play size={15} /> Explore a sample
      </button>
    </div>
  );
}

function QuickStart(actions: Start) {
  return (
    <section className="quick-start" aria-label="Start a project">
      <div>
        <h2>Got another one?</h2>
        <p>
          Drop a video or a podcast anywhere on this page to start a new
          project.
        </p>
      </div>
      <StartButtons {...actions} />
    </section>
  );
}

function Projects({
  projects,
  onOpen,
  onDelete,
}: {
  projects: Project[];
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
      <div className="section-heading">
        <h2>
          Your projects <span>{projects.length}</span>
        </h2>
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
          <h3>{name}</h3>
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

function Hero(actions: Start) {
  return (
    <section className="hero">
      <div className="hero-copy">
        <span className="pill">
          <Sparkles size={12} /> THE OPEN-SOURCE CREATOR STUDIO
        </span>
        <h2>
          Long story.
          <br />
          <em>Short-form magic.</em>
        </h2>
        <p>
          Turn your videos into scroll-stopping clips.
          <br />
          Drop one anywhere on this page to begin.
        </p>
        <StartButtons {...actions} />
        <div className="hero-footnote">
          {["No watermarks", "No subscriptions", "Works without an AI key"].map(
            (promise) => (
              <span key={promise}>
                <Check size={13} aria-hidden="true" /> {promise}
              </span>
            ),
          )}
        </div>
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="orbit" />
        <div className="orbit orbit-two" />
        <div className="floating-label label-top">
          <Sparkles size={13} /> A little AI. A lot of you.
        </div>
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
          <span className="score-dot" /> One great moment. Endless
          possibilities.
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { Icon: Upload, text: "Bring your video" },
  { Icon: WandSparkles, text: "Find the good stuff" },
  { Icon: Clapperboard, text: "Make it unmistakably you" },
  { Icon: ArrowDownToLine, text: "Export. Post. Repeat." },
];
function Workflow() {
  return (
    <section className="workflow-strip" aria-label="How it works">
      {STEPS.flatMap(({ Icon, text }, index) => [
        index > 0 && (
          <ArrowRight key={`to-${text}`} size={15} aria-hidden="true" />
        ),
        <div key={text}>
          <span>0{index + 1}</span>
          <Icon size={17} aria-hidden="true" />
          <p>{text}</p>
        </div>,
      ])}
    </section>
  );
}
