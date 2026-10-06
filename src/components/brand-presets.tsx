"use client";
import { useEffect, useState } from "react";
import { BookmarkPlus, Check, RotateCcw, Trash2, X } from "lucide-react";
import { listBrands, saveBrand, deleteBrand } from "@/lib/storage";
import {
  type BrandPreset,
  type Project,
  type VisualSettings,
  uid,
} from "@/lib/types";
export function BrandPresets({
  project,
  onApply,
  onNotify,
}: {
  project: Project;
  onApply: (changes: Partial<VisualSettings>) => void;
  onNotify: (message: string) => void;
}) {
  const [presets, setPresets] = useState<BrandPreset[]>([]),
    [saving, setSaving] = useState(false),
    [name, setName] = useState(""),
    [selected, setSelected] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    listBrands()
      .then((p) => {
        if (active) setPresets(p);
      })
      .catch(() => onNotify("Caption presets could not be loaded."));
    return () => {
      active = false;
    };
  }, [onNotify]);
  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const preset: BrandPreset = {
        id: uid(),
        name: name.trim(),
        captionStyle: project.captionStyle,
        accent: project.accent,
        captionPosition: project.captionPosition,
        fontSize: project.fontSize,
      };
      await saveBrand(preset);
      setPresets([...presets, preset]);
      setSelected(preset.id);
      setName("");
      setSaving(false);
      onNotify("Caption preset saved on this device.");
    } catch {
      onNotify("Could not save this preset. Browser storage may be full.");
    } finally {
      setBusy(false);
    }
  }
  function apply(id: string) {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    const { captionStyle, accent, fontSize, captionPosition } = preset;
    onApply({ captionStyle, accent, fontSize, captionPosition });
    onNotify(`Applied ${preset.name}.`);
  }
  return (
    <div className="brand-presets">
      <div className="range-heading">
        <label htmlFor="brand-preset">Your caption presets</label>
        <button
          className="icon-button"
          aria-label="Save caption preset"
          onClick={() => setSaving(true)}
        >
          <BookmarkPlus size={15} />
        </button>
      </div>
      {saving ? (
        <div className="preset-save">
          <input
            autoFocus
            aria-label="Preset name"
            maxLength={60}
            placeholder="e.g. My channel"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
              if (e.key === "Escape") setSaving(false);
            }}
          />
          <button
            disabled={!name.trim() || busy}
            className="icon-button"
            aria-label="Confirm save preset"
            onClick={save}
          >
            <Check size={16} />
          </button>
          <button
            className="icon-button"
            aria-label="Cancel preset"
            onClick={() => setSaving(false)}
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <div className="preset-select">
          <select
            id="brand-preset"
            value={selected}
            onChange={(e) => {
              const id = e.target.value;
              setSelected(id);
              apply(id);
            }}
          >
            <option value="">
              {presets.length
                ? "Choose a saved style"
                : "Save your current style"}
            </option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {selected && (
            <button
              className="icon-button"
              aria-label="Apply selected preset"
              title="Apply selected preset"
              onClick={() => apply(selected)}
            >
              <RotateCcw size={14} />
            </button>
          )}
          {selected && (
            <button
              className="icon-button"
              aria-label="Delete selected preset"
              onClick={async () => {
                try {
                  await deleteBrand(selected);
                  setPresets(presets.filter((p) => p.id !== selected));
                  setSelected("");
                  onNotify(
                    "Preset deleted. Your current captions are unchanged.",
                  );
                } catch {
                  onNotify("Could not delete this preset.");
                }
              }}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      )}
      <p className="hint">
        Choose All clips or This clip above before applying a preset.
      </p>
    </div>
  );
}
