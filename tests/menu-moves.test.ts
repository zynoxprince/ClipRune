import { describe, expect, it } from "vitest";
import { nextItem, placeMenu } from "@/lib/menu-moves";

describe("the place of a menu", () => {
  const window = { width: 1000, height: 700 };
  const menu = { width: 220, height: 300 };
  const button = (left: number, top: number) => ({
    ...{ left, top },
    ...{ right: left + 30, bottom: top + 30 },
  });

  it("is right below its button, and begins with it", () => {
    expect(placeMenu(button(100, 50), menu, window)).toEqual({
      left: 100,
      top: 86,
    });
  });

  it("ends with a button at the right edge", () => {
    expect(placeMenu(button(960, 50), menu, window).left).toBe(770);
  });

  it("is above a button that has too little room below", () => {
    expect(placeMenu(button(100, 600), menu, window).top).toBe(294);
  });

  it("never leaves the window", () => {
    const phone = { width: 320, height: 400 };
    const { left, top } = placeMenu(button(150, 200), menu, phone);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + menu.width).toBeLessThanOrEqual(phone.width - 8);
    expect(top).toBeGreaterThanOrEqual(8);
    expect(top + menu.height).toBeLessThanOrEqual(phone.height - 8);
    // One that is taller begins at the top, and can be scrolled.
    const tall = { width: 220, height: 900 };
    expect(placeMenu(button(150, 200), tall, phone).top).toBe(8);
  });
});

describe("keys in a menu", () => {
  const names = ["AI settings", "Device storage", "Dark theme", "Help"];

  it("go around in both directions", () => {
    expect(nextItem(names, 0, "ArrowDown")).toBe(1);
    expect(nextItem(names, 3, "ArrowDown")).toBe(0);
    expect(nextItem(names, 0, "ArrowUp")).toBe(3);
    expect(nextItem(names, 2, "Home")).toBe(0);
    expect(nextItem(names, 0, "End")).toBe(3);
    // Nothing has the focus yet.
    expect(nextItem(names, -1, "ArrowDown")).toBe(0);
    expect(nextItem(names, -1, "ArrowUp")).toBe(3);
  });

  it("find names by their first letter, one after the other", () => {
    expect(nextItem(names, 0, "d")).toBe(1);
    expect(nextItem(names, 1, "D")).toBe(2);
    expect(nextItem(names, 2, "d")).toBe(1);
    // A letter without a name must not become a shortcut of the editor.
    expect(nextItem(names, 2, "s")).toBe(2);
  });

  it("are left alone if they mean something else", () => {
    for (const key of ["Enter", " ", "Escape", "Tab", "F5"])
      expect(nextItem(names, 1, key)).toBeUndefined();
    expect(nextItem([], -1, "ArrowDown")).toBeUndefined();
  });
});
