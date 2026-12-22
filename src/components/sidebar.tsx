"use client";
import {
  ArrowUpRight,
  CircleHelp,
  HardDrive,
  LayoutGrid,
  MonitorDown,
  Moon,
  MoreHorizontal,
  Plus,
  Settings2,
  Sun,
} from "lucide-react";
import { installApp } from "@/lib/install-app";
import { useInstallation } from "./use-device";
import { useTheme } from "./use-theme";

/** Navigation; while editing it folds down to icons to leave room for work. */
export function Sidebar({
  editing,
  projectCount,
  onHome,
  onImport,
  onSettings,
  onStorage,
  onHelp,
}: {
  editing: boolean;
  projectCount: number;
  onHome: () => void;
  onImport: () => void;
  onSettings: () => void;
  onStorage: () => void;
  onHelp: () => void;
}) {
  const tip = (label: string) => (editing ? label : undefined);
  const { theme, switchTheme } = useTheme();
  const themeLabel = theme === "dark" ? "Light theme" : "Dark theme";
  const installable = useInstallation() === "offered";
  return (
    <aside className="sidebar">
      <button className="brand" onClick={onHome} aria-label="ClipRune home">
        <span className="brand-mark">
          <i />
          <i />
          <i />
        </span>
        <span>
          cliprune<span className="brand-dot">.</span>
        </span>
      </button>
      <div className="workspace-label">YOUR WORKSPACE</div>
      <nav>
        <button
          className={editing ? "nav-item" : "nav-item active"}
          title={tip("All projects")}
          onClick={onHome}
        >
          <LayoutGrid size={18} /> All projects{" "}
          <span className="nav-count">{projectCount}</span>
        </button>
        <button
          className="nav-item"
          title={tip("New project")}
          onClick={onImport}
        >
          <Plus size={18} /> New project
        </button>
        <button
          className="nav-item"
          title={tip("AI settings")}
          onClick={onSettings}
        >
          <Settings2 size={18} /> AI settings
        </button>
        <button
          className="nav-item"
          title={tip("Device storage")}
          onClick={onStorage}
        >
          <HardDrive size={18} />
          Device storage
        </button>
        <button
          className="nav-item"
          title={tip(themeLabel)}
          onClick={switchTheme}
        >
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}{" "}
          {themeLabel}
        </button>
        {installable && (
          <button
            className="nav-item"
            title={tip("Install app")}
            onClick={() => void installApp()}
          >
            <MonitorDown size={18} /> Install app
          </button>
        )}
      </nav>
      {editing && (
        <button
          className="nav-item sidebar-help"
          title="Help and shortcuts"
          onClick={onHelp}
        >
          <CircleHelp size={18} /> Help
        </button>
      )}
      <div className="sidebar-bottom">
        <div className="local-card">
          <span className="status-dot" /> YOUR CONTENT. YOURS.
          <p>
            Local-first. Open-source.
            <br />
            Made for your next idea.
          </p>
          <a
            href="https://github.com/zynoxprince/ClipRune"
            target="_blank"
            rel="noreferrer"
          >
            Explore the source <ArrowUpRight size={13} />
          </a>
        </div>
        <button className="profile" onClick={onHelp}>
          <span className="avatar">Y</span>
          <span>
            Your personal studio<small>No account needed</small>
          </span>
          <MoreHorizontal size={17} />
        </button>
      </div>
    </aside>
  );
}
