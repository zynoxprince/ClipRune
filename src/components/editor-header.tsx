"use client";
import {
  ArrowLeft,
  ArrowUpRight,
  AudioLines,
  ChevronDown,
  Download,
  Film,
  History,
  Layers,
  ListVideo,
  Plus,
} from "lucide-react";
import { AppMenu } from "./app-menu";
import { CommandButton } from "./command-palette";
import { Menu } from "./menu";
import { useShortcutHint } from "./shortcut-keys";
import type { StudioDialog } from "./studio-commands";
import { UndoRedo } from "./undo-redo";
import styles from "./editor-header.module.css";

export function EditorHeader({
  name,
  source,
  status,
  problem,
  canUndo,
  canRedo,
  canExport,
  clipCount,
  onName,
  onHome,
  onOpen,
  onVideos,
  onUndo,
  onRedo,
  onBackup,
  onExport,
  onExportSound,
}: {
  name: string;
  /** What the project is made of: a video, or a recording. */
  source: string;
  /** Whether the work is saved, in words. */
  status: string;
  problem: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canExport: boolean;
  clipCount: number;
  onName: (name: string) => void;
  onHome: () => void;
  onOpen: (dialog: StudioDialog | "palette" | "shortcuts") => void;
  /** Absent without a source that others can be added to. */
  onVideos?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onBackup: () => void;
  onExport: () => void;
  onExportSound: () => void;
}) {
  const hint = useShortcutHint();
  // Phones only have room for the first word of it.
  const [short, rest] = status.split(/(?= on this device)/);
  return (
    <div className="editor-heading">
      <div className="editor-title">
        <button
          className="icon-button"
          onClick={onHome}
          aria-label="Back to projects"
          title="Back to projects"
        >
          <ArrowLeft size={19} />
        </button>
        <div>
          <input
            className="title-input"
            aria-label="Project name"
            value={name}
            maxLength={300}
            onChange={(event) => onName(event.target.value)}
          />
          <span className="save-status">
            <span className={`status-dot ${problem ? "danger" : ""}`} />
            <span>
              {short}
              <small>{rest}</small>
            </span>
          </span>
        </div>
      </div>
      <CommandButton onClick={() => onOpen("palette")} />
      <div className="button-row">
        <UndoRedo
          className={styles.history}
          {...{ canUndo, canRedo, onUndo, onRedo }}
        />
        <AppMenu
          onOpen={onOpen}
          before={[
            {
              title: "This project",
              items: [
                onVideos && {
                  label: `Add ${source}s`,
                  Icon: ListVideo,
                  run: onVideos,
                },
                {
                  label: "Download a backup",
                  detail: "Your edits, without any media files",
                  Icon: Download,
                  run: onBackup,
                },
                {
                  label: "AI notebook",
                  detail: "What AI models have answered",
                  Icon: History,
                  run: () => onOpen("history"),
                },
              ],
            },
            {
              title: "ClipRune",
              items: [
                {
                  label: "New project",
                  Icon: Plus,
                  run: () => onOpen("import"),
                },
              ],
            },
          ]}
        />
        <div className={styles.export}>
          <button
            className="button primary compact"
            aria-label="Export clip"
            disabled={!canExport}
            title={hint("Export this clip", "export")}
            onClick={onExport}
          >
            <ArrowUpRight size={16} aria-hidden="true" /> Export
            <span> clip</span>
          </button>
          <Menu
            label="More ways to export"
            className="button primary compact"
            disabled={!clipCount}
            groups={[
              {
                items: [
                  {
                    label: "This clip",
                    detail: "As a video, the way you see it",
                    Icon: Film,
                    shortcut: "export",
                    disabled: !canExport,
                    run: onExport,
                  },
                  {
                    label: "Several clips or shapes",
                    detail:
                      clipCount > 1
                        ? `All ${clipCount.toLocaleString("en-US")} at once, or some of them`
                        : "In up to four shapes at once",
                    Icon: Layers,
                    run: () => onOpen("batch"),
                  },
                  {
                    label: "Only the sound",
                    detail: "As MP3, M4A or WAV",
                    Icon: AudioLines,
                    disabled: !canExport,
                    run: onExportSound,
                  },
                ],
              },
            ]}
          >
            <ChevronDown size={16} aria-hidden="true" />
          </Menu>
        </div>
      </div>
    </div>
  );
}
