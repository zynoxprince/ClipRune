"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  keepStartingStyle,
  readStartingStyle,
  USUAL_STYLE,
} from "@/lib/starting-style";
import { deleteBrand, listBrands, saveBrand } from "@/lib/storage";
import {
  ownStyle,
  presetFromSettings,
  STYLE_TEMPLATES,
  type Style,
} from "@/lib/style-templates";
import { uid, type BrandPreset, type VisualSettings } from "@/lib/types";

export type StyleTools = ReturnType<typeof useStyles>;

/** Styles that somebody saved in this browser, and the one projects start with. */
export function useStyles(notify: (message: string) => void) {
  const [presets, setPresets] = useState<BrandPreset[]>([]);
  const [starting, setStarting] = useState(USUAL_STYLE);
  /** Somebody is about to save the current style. */
  const [naming, setNaming] = useState(false);
  useEffect(() => {
    let active = true;
    listBrands()
      .then((saved) => {
        if (active) setPresets(saved);
      })
      .catch(() => notify("Your styles could not be loaded."))
      .finally(() => {
        if (active) setStarting(readStartingStyle());
      });
    return () => {
      active = false;
    };
  }, [notify]);
  const own = useMemo(() => presets.map(ownStyle), [presets]);
  const all = useMemo<Style[]>(() => [...own, ...STYLE_TEMPLATES], [own]);

  const start = useCallback((id: string) => {
    keepStartingStyle(id);
    setStarting(id);
  }, []);
  /** Resolves to whether this browser keeps it. */
  async function put(preset: BrandPreset) {
    try {
      await saveBrand(preset);
    } catch {
      notify("Could not save this style. Browser storage may be full.");
      return false;
    }
    setPresets((before) =>
      before.some(({ id }) => id === preset.id)
        ? before.map((other) => (other.id === preset.id ? preset : other))
        : [...before, preset],
    );
    return true;
  }
  const presetOf = ({ id }: Style) =>
    presets.find((preset) => ownStyle(preset).id === id);

  return {
    own,
    /** Those of one's own come first. */
    all,
    starting,
    start,
    naming,
    setNaming,
    /** Keeps how something looks now under a name. */
    async save(
      name: string,
      settings: VisualSettings,
      { starts }: { starts: boolean },
    ) {
      const preset = {
        ...presetFromSettings(settings),
        id: uid(),
        name,
        createdAt: Date.now(),
      } as BrandPreset;
      if (!(await put(preset))) return false;
      if (starts) start(ownStyle(preset).id);
      notify(
        starts
          ? `“${name}” is saved, and new projects start with it.`
          : `“${name}” is saved on this device.`,
      );
      return true;
    },
    async rename(style: Style, name: string) {
      const preset = presetOf(style);
      if (preset && name && name !== preset.name)
        await put({ ...preset, name });
    },
    /** Lets a style look like something does now, under the name it has now. */
    async change(style: Style, name: string, settings: VisualSettings) {
      const preset = presetOf(style);
      if (!preset) return;
      const { id, createdAt } = preset;
      const changed = {
        ...presetFromSettings(settings),
        id,
        name,
        ...(createdAt && { createdAt }),
      } as BrandPreset;
      if (await put(changed)) notify(`“${name}” looks like this from now on.`);
    },
    async remove(style: Style) {
      const preset = presetOf(style);
      if (!preset) return;
      try {
        await deleteBrand(preset.id);
      } catch {
        notify("Could not delete this style.");
        return;
      }
      setPresets((before) => before.filter(({ id }) => id !== preset.id));
      if (starting === style.id) start(USUAL_STYLE);
      notify(`Deleted “${preset.name}”. Your clips stay as they are.`);
    },
  };
}
