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
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  WandSparkles,
} from "lucide-react";
import { formatTime } from "@/lib/transcript";
import type { Project } from "@/lib/types";
type DashboardProps = {
  projects: Project[];
  ready: boolean;
  onImport: () => void;
  onHelp: () => void;
  onDemo: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
};
export function Dashboard({
  projects,
  ready,
  onImport,
  onHelp,
  onDemo,
  onOpen,
  onDelete,
}: DashboardProps) {
  const [search, setSearch] = useState("");
  const filtered = projects.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase()),
  );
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
        <button className="button primary" onClick={() => onImport()}>
          <Plus size={18} /> New project
        </button>
      </div>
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
            Find the hook. Make it yours. Share it everywhere.
          </p>
          <div className="button-row">
            <button className="button primary" onClick={() => onImport()}>
              <Upload size={16} /> Import a video
            </button>
            <button className="button hero-secondary" onClick={onDemo}>
              <Play size={15} /> Explore a sample
            </button>
          </div>
          <div className="hero-footnote">
            <Check size={13} /> No watermarks <span>·</span>
            <Check size={13} /> No subscriptions <span>·</span>
            <Check size={13} /> Your own AI key
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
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
      <section className="workflow-strip">
        <div>
          <span>01</span>
          <Upload size={17} />
          <p>Bring your video</p>
        </div>
        <ArrowRight size={15} />
        <div>
          <span>02</span>
          <WandSparkles size={17} />
          <p>Find the good stuff</p>
        </div>
        <ArrowRight size={15} />
        <div>
          <span>03</span>
          <Clapperboard size={17} />
          <p>Make it unmistakably you</p>
        </div>
        <ArrowRight size={15} />
        <div>
          <span>04</span>
          <ArrowDownToLine size={17} />
          <p>Export. Post. Repeat.</p>
        </div>
      </section>
      <section className="projects-section">
        <div className="section-heading">
          <h2>
            Your projects <span>{projects.length}</span>
          </h2>
          <div className="search-box">
            <Search size={16} />
            <input
              aria-label="Search projects"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects…"
            />
          </div>
        </div>
        {!ready ? (
          <div className="empty-state">
            <LoaderCircle className="spin" /> Loading your studio…
          </div>
        ) : (
          <div className="project-grid">
            <button className="new-project-card" onClick={() => onImport()}>
              <span>
                <Plus size={23} />
              </span>
              <strong>Create something great</strong>
              <small>Import your first—or your next—video</small>
            </button>
            {filtered.map((p, i) => (
              <article className="project-card" key={p.id}>
                <button
                  className={`project-thumbnail thumb-${i % 3}`}
                  onClick={() => onOpen(p.id)}
                  aria-label={`Open ${p.name}`}
                >
                  <span className="thumbnail-glyph">
                    <Film size={34} />
                  </span>
                  <span className="project-duration">
                    {formatTime(p.duration)}
                  </span>
                  <span className="thumbnail-label">
                    {p.demo ? "SAMPLE PROJECT" : "LOCAL PROJECT"}
                  </span>
                </button>
                <div className="project-details">
                  <button onClick={() => onOpen(p.id)}>
                    <h3>{p.name}</h3>
                  </button>
                  <div>
                    <span>
                      {p.clips.length} clips ·{" "}
                      {new Date(p.updatedAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                    <button
                      className="icon-button"
                      aria-label={`Delete ${p.name}`}
                      onClick={() => onDelete(p.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
        {search && !filtered.length && (
          <p className="muted">No projects match “{search}”.</p>
        )}
      </section>
      <footer className="dashboard-footer">
        <span>Built for creators. Owned by everyone.</span>
        <button className="text-link" onClick={() => onHelp()}>
          Meet your new workflow <ArrowUpRight size={13} />
        </button>
      </footer>
    </div>
  );
}
