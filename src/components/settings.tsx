"use client";
import { useState } from "react";
import { ExternalLink, Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { Dialog } from "./dialog";
import { parseServiceUrl } from "@/lib/url-import";
import {
  IMAGE_MODELS,
  IMAGE_QUALITIES,
  MODEL_ID_PATTERN,
  TEXT_MODEL_CHOICES as MODEL_CHOICES,
  getImageModel,
  type ImageQuality,
} from "@/lib/ai-models";
function serviceOk(value: string) {
  if (!value.trim()) return true;
  try {
    parseServiceUrl(value);
    return true;
  } catch {
    return false;
  }
}
export type Settings = {
  key: string;
  model: string;
  /** OpenRouter image model for B-roll. */
  imageModel: string;
  /** Rendering quality for image models that support it. */
  imageQuality: ImageQuality;
  /** Address of a video download service the user runs; optional. */
  downloader?: string;
};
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
    [imageModel, setImageModel] = useState(
      getImageModel(settings.imageModel).id,
    ),
    [imageQuality, setImageQuality] = useState(settings.imageQuality),
    [downloader, setDownloader] = useState(settings.downloader ?? ""),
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
      <label className="field-label" htmlFor="image-model">
        B-roll image model
      </label>
      <select
        id="image-model"
        value={imageModel}
        onChange={(e) => setImageModel(getImageModel(e.target.value).id)}
      >
        {IMAGE_MODELS.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name} · {choice.detail}
          </option>
        ))}
      </select>
      {getImageModel(imageModel).quality && (
        <>
          <label className="field-label" htmlFor="image-quality">
            Image quality
          </label>
          <select
            id="image-quality"
            value={imageQuality}
            onChange={(e) => setImageQuality(e.target.value as ImageQuality)}
          >
            {IMAGE_QUALITIES.map((quality) => (
              <option key={quality} value={quality}>
                {quality[0].toUpperCase() + quality.slice(1)}
                {quality === "low" ? " · cheapest and fastest (default)" : ""}
                {quality === "high" ? " · sharpest, costs the most" : ""}
              </option>
            ))}
          </select>
        </>
      )}
      <label className="field-label" htmlFor="downloader">
        Video download service <span className="muted">(optional)</span>
      </label>
      <input
        id="downloader"
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        placeholder="https://downloads.example.com/fetch"
        value={downloader}
        onChange={(e) => setDownloader(e.target.value)}
      />
      <p className="hint">
        Lets “Paste a link” accept YouTube and other page links by asking a
        service that you run. ClipRune includes no downloader. Only use videos
        you own or have permission to use: downloading from a site can break its
        terms.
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
          disabled={
            !MODEL_ID_PATTERN.test(model.trim()) || !serviceOk(downloader)
          }
          onClick={() =>
            onSave({
              key: key.trim(),
              model: model.trim(),
              imageModel,
              imageQuality,
              downloader: downloader.trim() || undefined,
            })
          }
        >
          Save settings
        </button>
      </div>
    </Dialog>
  );
}
