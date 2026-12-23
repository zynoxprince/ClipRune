import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseTheme,
  currentTheme,
  showTheme,
  subscribeTheme,
  THEME_COLORS,
  THEME_SCRIPT,
} from "@/lib/theme";

describe("colors", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const tokens = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    const block = css.slice(start, css.indexOf("}", start));
    return Object.fromEntries(
      [...block.matchAll(/--([\w-]+): (#[0-9a-f]+);/g)].map(
        ([, name, color]) => [name, color],
      ),
    );
  };
  const themes = {
    light: tokens(":root"),
    dark: tokens('[data-theme="dark"]'),
  };
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, index) => sum + v * [0.2126, 0.7152, 0.0722][index], 0);
  const contrast = (a: string, b: string) => {
    const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
  };
  const surfaces = [
    ...["bg", "surface", "raised", "sunken", "stage", "field"],
    ...["hover", "timeline", "tint"],
  ];
  const readable = [
    ...["ink", "text", "muted"].flatMap((ink) =>
      surfaces.map((surface) => [ink, surface]),
    ),
    ["tint-ink", "tint"],
    ["accent", "tint"],
    ["accent", "surface"],
    ["accent", "bg"],
    ["accent", "sunken"],
    ["lime-ink", "lime"],
    ["lime-ink", "lime-hover"],
    ["strong-ink", "strong"],
    ["strong-ink", "strong-hover"],
    ["danger", "surface"],
    ["danger", "danger-soft"],
    ["warning", "warning-soft"],
    ["cue-ink", "cue-fill"],
    ["chip-ink", "chip"],
    ["chip-ink", "chip-hover"],
    ["cutaway-ink", "cutaway"],
    ["words-ink", "words"],
    ["view-ink", "view"],
    ["views-ink", "views"],
    ["sounds-ink", "sounds"],
    ["bleeps-ink", "bleeps"],
    ["text", "track"],
  ];
  const visible = [
    ...surfaces.map((surface) => ["focus", surface]),
    ["tint-line", "surface"],
    ["control", "surface"],
    ["playhead", "track"],
    ["focus-mark", "track"],
    ["wave", "track"],
    ["cutaway", "track"],
    ["words", "track"],
    ["view", "track"],
    ["sounds", "track"],
    ["bleeps", "track"],
    ["bleeps", "surface"],
  ];

  it("is the same around the page as on it", () => {
    expect(THEME_COLORS).toEqual({
      light: `#${themes.light.bg.slice(1)}`,
      dark: `#${themes.dark.bg.slice(1)}`,
    });
  });

  it("has a dark version of every one", () => {
    expect(Object.keys(themes.light).length).toBeGreaterThan(40);
    expect(Object.keys(themes.dark)).toEqual(Object.keys(themes.light));
  });

  // The limits of WCAG 2.2 AA for text and for parts of controls.
  it.each(["light", "dark"] as const)("can be told apart when %s", (name) => {
    const theme = themes[name];
    const weak = [
      ...readable.map(([a, b]) => ({ a, b, least: 4.5 })),
      ...visible.map(([a, b]) => ({ a, b, least: 3 })),
      ...["danger-fill", "danger-fill-hover"].map((b) => ({
        a: "white",
        b,
        least: 4.5,
      })),
    ].filter(
      ({ a, b, least }) =>
        contrast(a === "white" ? "#ffffff" : theme[a], theme[b]) < least,
    );
    expect(weak).toEqual([]);
  });
});

describe("choosing a theme", () => {
  let saved: Map<string, string>;
  let dark: boolean;
  let system: EventTarget;
  let page: {
    documentElement: { dataset: Record<string, string> };
    querySelectorAll: (selector: string) => typeof around;
  };
  /** The colors that a browser gives the parts of the window around the page. */
  let around: { setAttribute: (name: string, value: string) => void }[];
  let colors: string[];
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  };
  const refusing = {
    getItem: () => {
      throw new Error("Not allowed.");
    },
    setItem: () => {
      throw new Error("Not allowed.");
    },
    removeItem: () => {
      throw new Error("Not allowed.");
    },
  };
  const matchMedia = () =>
    Object.defineProperty(system, "matches", {
      get: () => dark,
      configurable: true,
    });
  /** What the page looks like before any other script has loaded. */
  const firstPaint = (localStorage: object) => {
    page.documentElement.dataset.theme = "light";
    runInNewContext(THEME_SCRIPT, { localStorage, matchMedia, document: page });
    return page.documentElement.dataset.theme;
  };

  beforeEach(() => {
    saved = new Map();
    dark = false;
    system = new EventTarget();
    colors = ["", ""];
    around = colors.map((_, index) => ({
      setAttribute: (_name, value) => void (colors[index] = value),
    }));
    page = {
      documentElement: { dataset: {} },
      querySelectorAll: () => around,
    };
    vi.stubGlobal("matchMedia", matchMedia);
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", page);
  });
  afterEach(() => {
    chooseTheme(dark ? "dark" : "light");
    vi.unstubAllGlobals();
  });

  it("follows the device until somebody chooses", () => {
    for (dark of [false, true]) {
      expect(currentTheme()).toBe(dark ? "dark" : "light");
      expect(firstPaint(storage)).toBe(currentTheme());
    }
    chooseTheme("light");
    for (dark of [false, true]) {
      expect(currentTheme()).toBe("light");
      expect(firstPaint(storage)).toBe("light");
    }
  });

  it("follows the device again once both agree", () => {
    chooseTheme("dark");
    expect(saved.size).toBe(1);
    chooseTheme("light");
    expect(saved.size).toBe(0);
    dark = true;
    expect(currentTheme()).toBe("dark");
  });

  it("ignores values it does not know", () => {
    chooseTheme("dark");
    saved.set([...saved.keys()][0], "purple");
    expect(currentTheme()).toBe("light");
    expect(firstPaint(storage)).toBe("light");
  });

  it("works for as long as the page is open without storage", () => {
    vi.stubGlobal("localStorage", refusing);
    expect(firstPaint(refusing)).toBe("light");
    chooseTheme("dark");
    expect(currentTheme()).toBe("dark");
    chooseTheme("light");
    expect(currentTheme()).toBe("light");
  });

  it("tells about choices, other tabs and the device until it is left", () => {
    const seen: string[] = [];
    const stop = subscribeTheme(() => {
      showTheme();
      seen.push(page.documentElement.dataset.theme);
    });
    chooseTheme("dark");
    // One of them is for light devices, and one for dark ones.
    expect(colors).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
    saved.clear();
    window.dispatchEvent(new Event("storage"));
    dark = true;
    system.dispatchEvent(new Event("change"));
    expect(seen).toEqual(["dark", "light", "dark"]);
    stop();
    chooseTheme("light");
    window.dispatchEvent(new Event("storage"));
    system.dispatchEvent(new Event("change"));
    expect(seen).toHaveLength(3);
  });
});
