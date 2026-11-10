"use client";
import { useState } from "react";
import { ExternalLink, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { Dialog } from "./dialog";
const MODEL_CHOICES = [
  {
    id: "anthropic/claude-sonnet-5.5",
    name: "Claude Sonnet 5.5",
    detail: "Default: strong editorial judgment for clips and translation",
  },
  {
    id: "openai/gpt-4o-mini",
    name: "GPT-4o mini",
    detail: "Fast, economical clip discovery",
  },
  {
    id: "google/gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    detail: "Large context for longer transcripts",
  },
  {
    id: "openai/gpt-4.1",
    name: "GPT-4.1",
    detail: "A more capable editorial model",
  },
];
export type Settings = { key: string; model: string };
export function SettingsDialog({
  settings,
  onSave,
  onClose,
}: {
  settings: Settings;
  onSave: (s: Settings) => void;
  onClose: () => void;
}) {
  const [key, setKey] = useState(settings.key),
    [model, setModel] = useState(settings.model),
    [visible, setVisible] = useState(false),
    [custom, setCustom] = useState(
      !MODEL_CHOICES.some((choice) => choice.id === settings.model),
    );
  return (
    <Dialog title="Your AI, your choice" onClose={onClose}>
      <p className="muted">
        Connect OpenRouter to discover moments worth sharing. Editing and
        exporting are always free.
      </p>
      <label className="field-label" htmlFor="api-key">
        OpenRouter API key
      </label>
      <div className="input-action">
        <KeyRound size={16} />
        <input
          id="api-key"
          autoComplete="off"
          spellCheck={false}
          type={visible ? "text" : "password"}
          placeholder="sk-or-v1-…"
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button
          className="icon-button"
          aria-label={visible ? "Hide API key" : "Show API key"}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      <a
        className="text-link"
        href="https://openrouter.ai/keys"
        target="_blank"
        rel="noreferrer"
      >
        Get an OpenRouter key <ExternalLink size={13} />
      </a>
      <label className="field-label" htmlFor="model-choice">
        Choose your AI editor
      </label>
      <select
        id="model-choice"
        value={custom ? "custom" : model}
        onChange={(e) => {
          if (e.target.value === "custom") setCustom(true);
          else {
            setCustom(false);
            setModel(e.target.value);
          }
        }}
      >
        {MODEL_CHOICES.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name} · {choice.detail}
          </option>
        ))}
        <option value="custom">Use another OpenRouter model</option>
      </select>
      {custom && (
        <>
          <label className="field-label" htmlFor="ai-model">
            Model ID
          </label>
          <input
            id="ai-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="provider/model-name"
            maxLength={150}
          />
        </>
      )}
      <p className="hint">
        Provider pricing applies. You can review current prices on{" "}
        <a
          className="text-link"
          href="https://openrouter.ai/models"
          target="_blank"
          rel="noreferrer"
        >
          OpenRouter
        </a>
        . Custom models must support JSON output.
      </p>
      <div className="notice">
        <ShieldCheck size={20} />
        <p>
          Your key stays in this tab’s memory and is cleared on refresh.
          Analysis sends your transcript and key through this app to OpenRouter.
          Your video stays on this device.
        </p>
      </div>
      <div className="dialog-actions">
        <button className="button secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          className="button primary"
          disabled={!/^[a-zA-Z0-9_.:/-]{3,150}$/.test(model.trim())}
          onClick={() => onSave({ key: key.trim(), model: model.trim() })}
        >
          Save settings
        </button>
      </div>
    </Dialog>
  );
}
