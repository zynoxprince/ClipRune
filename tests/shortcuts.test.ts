import { describe, expect, it } from "vitest";
import {
  SHORTCUT_GROUPS,
  shortcutAllowed,
  shortcutFor,
  shortcutKeys,
} from "../src/lib/shortcuts";

const press = (
  key: string,
  held: Partial<Record<"ctrl" | "meta" | "alt" | "shift", boolean>> = {},
) =>
  shortcutFor({
    key,
    code: key === " " ? "Space" : "",
    ctrlKey: !!held.ctrl,
    metaKey: !!held.meta,
    altKey: !!held.alt,
    shiftKey: !!held.shift,
  });

describe("keyboard shortcuts", () => {
  it("understands every key it lists, on both kinds of keyboard", () => {
    const named: Record<string, string> = {
      Space: " ",
      "←": "ArrowLeft",
      "→": "ArrowRight",
    };
    for (const { id, keys } of SHORTCUT_GROUPS.flatMap((g) => g.items))
      for (const combo of keys) {
        const key = combo.at(-1)!;
        const held = {
          shift: combo.includes("Shift") || "?<>+".includes(key),
        };
        const mod = combo.includes("Mod");
        expect(
          press(named[key] ?? key.toLowerCase(), { ...held, ctrl: mod }),
          combo.join("+"),
        ).toBe(id);
        if (mod)
          expect(press(key.toLowerCase(), { ...held, meta: true })).toBe(id);
      }
    expect(shortcutKeys("undo")).toEqual(["Mod", "Z"]);
  });
  it("leaves the browser's and the system's own shortcuts alone", () => {
    for (const key of ["s", "r", "l", "n", "f", "d", "+", "-", "Delete"])
      expect(press(key, { ctrl: true }), key).toBeUndefined();
    expect(press("s", { alt: true })).toBeUndefined();
    // AltGr + E types a euro sign on many European keyboards.
    expect(press("e", { ctrl: true, alt: true })).toBeUndefined();
    expect(press("D", { shift: true })).toBeUndefined();
    expect(press("Tab")).toBeUndefined();
    expect(press("Escape")).toBeUndefined();
  });
  it("never steals typing, and leaves focused controls their own keys", () => {
    for (const target of ["text", "choice"] as const) {
      expect(shortcutAllowed("delete", target, "Backspace")).toBe(false);
      expect(shortcutAllowed("undo", target, "z")).toBe(false);
      expect(shortcutAllowed("palette", target, "k")).toBe(true);
    }
    // Space activates a focused button; K still plays.
    expect(shortcutAllowed("play", "button", " ")).toBe(false);
    expect(shortcutAllowed("play", "button", "k")).toBe(true);
    expect(shortcutAllowed("forward", "button", "ArrowRight")).toBe(true);
    expect(shortcutAllowed("forward", "range", "ArrowRight")).toBe(false);
    expect(shortcutAllowed("play", "range", " ")).toBe(true);
  });
});
