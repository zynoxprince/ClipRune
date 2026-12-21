"use client";
import {
  ArrowLeft,
  ArrowUpRight,
  Download,
  History,
  Layers,
  Redo2,
  Settings2,
  Undo2,
} from "lucide-react";
import { CommandButton } from "./command-palette";
import { useShortcutHint } from "./shortcut-keys";

export function EditorHeader({
  name,
  status,
  problem,
  canUndo,
  canRedo,
  canExport,
  canBatch,
  onName,
  onHome,
  onCommands,
  onSettings,
  onUndo,
  onRedo,
  onHistory,
  onBackup,
  onBatch,
  onExport,
}: {
  name: string;
  /** Whether the work is saved, in words. */
  status: string;
  problem: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canExport: boolean;
  canBatch: boolean;
  onName: (name: string) => void;
  onHome: () => void;
  onCommands: () => void;
  onSettings: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onHistory: () => void;
  onBackup: () => void;
  onBatch: () => void;
  onExport: () => void;
}) {
  const hint = useShortcutHint();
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
            {status}
          </span>
        </div>
      </div>
      <CommandButton onClick={onCommands} />
      <button
        className="icon-button phone-only"
        onClick={onSettings}
        aria-label="AI settings"
      >
        <Settings2 size={18} />
      </button>
      <div className="button-row">
        <button
          className="icon-button"
          disabled={!canUndo}
          onClick={onUndo}
          aria-label="Undo"
          title={hint("Undo", "undo")}
        >
          <Undo2 size={17} />
        </button>
        <button
          className="icon-button"
          disabled={!canRedo}
          onClick={onRedo}
          aria-label="Redo"
          title={hint("Redo", "redo")}
        >
          <Redo2 size={17} />
        </button>
        <button
          className="icon-button"
          aria-label="Analysis history"
          title="AI notebook"
          onClick={onHistory}
        >
          <History size={17} />
        </button>
        <button
          className="icon-button"
          onClick={onBackup}
          aria-label="Backup"
          title="Download a project backup"
        >
          <Download size={17} />
        </button>
        <button
          className="icon-button"
          aria-label="Batch export"
          title="Export several clips"
          disabled={!canBatch}
          onClick={onBatch}
        >
          <Layers size={17} />
        </button>
        <button
          className="button primary compact"
          disabled={!canExport}
          title={hint("Export this clip", "export")}
          onClick={onExport}
        >
          <ArrowUpRight size={16} /> Export clip
        </button>
      </div>
    </div>
  );
}
