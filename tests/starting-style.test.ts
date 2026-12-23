import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captionSpan } from "../src/lib/caption-render";
import { emphasizeNew } from "../src/lib/emphasis";
import { finishClips, NO_FINISH } from "../src/lib/finish-clips";
import { projectSchema } from "../src/lib/project-schema";
import { recordedProject } from "../src/lib/recorded-project";
import {
  keepStartingStyle,
  readStartingStyle,
  startingStyle,
  startWith,
  USUAL_STYLE,
} from "../src/lib/starting-style";
import { deleteBrand, listBrands, saveBrand } from "../src/lib/storage";
import {
  hasStyle,
  isOwnStyle,
  isSavedAs,
  matchingTemplate,
  ownStyle,
  presetFromSettings,
  STYLE_TEMPLATES,
} from "../src/lib/style-templates";
import { applyStyle, changeShape } from "../src/lib/text-sizes";
import { createProject, type BrandPreset } from "../src/lib/types";

const fresh = () => createProject("New", 60, "new.mp4", 1920, 1080);
const channel = (changes: Partial<BrandPreset> = {}): BrandPreset => ({
  ...presetFromSettings({
    ...applyStyle(fresh(), { captionStyle: "glow", fontSize: 7 }, "9:16"),
    handle: "@channel",
    logo: "data:image/png;base64,AAAA",
    accent: "#ff8800",
  }),
  captionStyle: "glow",
  accent: "#ff8800",
  captionPosition: 76,
  fontSize: 7,
  id: "channel",
  name: "My channel",
  createdAt: 2,
  ...changes,
});

let stored: Record<string, string> = {};
beforeEach(() => {
  stored = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
    removeItem: (key: string) => void delete stored[key],
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const { id } of await listBrands()) await deleteBrand(id);
});

describe("styles of one's own", () => {
  it("are listed as they were saved, the oldest first", async () => {
    await saveBrand(channel({ id: "b", createdAt: 5 }));
    await saveBrand(channel({ id: "c", createdAt: 3 }));
    // Saved before anybody wrote down when.
    await saveBrand(channel({ id: "d", createdAt: undefined }));
    expect((await listBrands()).map(({ id }) => id)).toEqual(["d", "c", "b"]);
  });

  it("are used like templates, and are recognized in every shape", () => {
    const style = ownStyle(channel());
    expect(isOwnStyle(style)).toBe(true);
    expect(STYLE_TEMPLATES.some(isOwnStyle)).toBe(false);
    for (const aspect of ["9:16", "16:9", "1:1"] as const) {
      const project = changeShape(fresh(), aspect);
      expect(hasStyle(project, style)).toBe(false);
      const styled = applyStyle(project, style.style, style.aspect);
      expect(hasStyle(styled, style), aspect).toBe(true);
      expect(hasStyle({ ...styled, handle: "@other" }, style)).toBe(false);
    }
  });

  it("know how big their letters are when they were saved in another shape", () => {
    const wide = ownStyle(channel({ aspect: "16:9", fontSize: 5 }));
    const styled = applyStyle(fresh(), wide.style, wide.aspect);
    expect(styled).toMatchObject({ aspect: "9:16", fontSize: 8.3 });
    expect(hasStyle(styled, wide)).toBe(true);
    // One that does not know its shape is taken as it is.
    const old = ownStyle(channel({ aspect: undefined }));
    expect(hasStyle({ ...styled, ...old.style }, old)).toBe(true);
  });

  it("do not count what was never touched as a difference", () => {
    const style = ownStyle(channel());
    const styled = applyStyle(fresh(), style.style, style.aspect);
    // Settings that were taken back can be left behind without a value.
    const taken = { ...styled, captionWordLimit: undefined, look: undefined };
    expect(hasStyle(taken, style)).toBe(true);
    expect(isSavedAs(taken, style)).toBe(true);
  });

  it("can be brought up to date with anything that came later", () => {
    const { logo, ...plain } = channel();
    expect(logo).toBeDefined();
    const style = ownStyle(plain);
    const styled = applyStyle(fresh(), style.style, style.aspect);
    expect(isSavedAs(styled, style)).toBe(true);
    // Choosing the style would change nothing, but it lacks the new logo.
    const branded = { ...styled, logo: "data:image/png;base64,BBBB" };
    expect(hasStyle(branded, style)).toBe(true);
    expect(isSavedAs(branded, style)).toBe(false);
    // It also remembers in which shape projects start.
    const square = changeShape(styled, "1:1");
    expect(hasStyle(square, style)).toBe(true);
    expect(isSavedAs(square, style)).toBe(false);
    // An old one with four settings can be completed.
    const old = ownStyle({
      id: "old",
      name: "Old",
      captionStyle: "glow",
      accent: "#ff8800",
      captionPosition: 76,
      fontSize: 7,
    });
    expect(hasStyle({ ...styled, ...old.style }, old)).toBe(true);
    expect(isSavedAs({ ...styled, ...old.style }, old)).toBe(false);
  });

  it("can be given to clips that were found", () => {
    const project = {
      ...fresh(),
      cues: [{ id: "a", start: 0, end: 4, text: "The biggest mistake." }],
      clips: [
        { id: "one", title: "One", start: 0, end: 10 },
        { id: "two", title: "Two", start: 10, end: 20 },
      ],
    };
    const style = ownStyle(channel());
    const options = { ...NO_FINISH, template: style.id };
    const all = finishClips(project, ["one", "two"], options, [style]);
    expect(all).toMatchObject({ handle: "@channel", captionStyle: "glow" });
    expect(all.clips).toEqual(project.clips);
    const single = finishClips(project, ["two"], options, [style]);
    expect(single.captionStyle).toBe("pop");
    expect(single.clips[0]).toEqual(project.clips[0]);
    expect(single.clips[1].appearance).toMatchObject({ handle: "@channel" });
    // It was deleted since somebody chose it.
    expect(finishClips(project, ["one"], options)).toEqual(project);
  });
});

describe("the style that new projects start with", () => {
  it("is the usual one until somebody chooses", async () => {
    expect(readStartingStyle()).toBe(USUAL_STYLE);
    expect(await startingStyle()).toBeUndefined();
    const project = fresh();
    expect(startWith(project, undefined)).toBe(project);
    expect(matchingTemplate(project)?.id).toBe(USUAL_STYLE);
  });

  it("can be a template, which leaves the shape alone", async () => {
    keepStartingStyle("podcast");
    const style = await startingStyle();
    expect(style?.name).toBe("Podcast");
    const project = startWith(fresh(), style);
    expect(matchingTemplate(project)?.id).toBe("podcast");
    expect(project.aspect).toBe("9:16");
    keepStartingStyle(USUAL_STYLE);
    expect(stored).toEqual({});
  });

  it("brings the shape along that it was saved in", async () => {
    const preset = channel({ aspect: "16:9", fontSize: 4 });
    await saveBrand(preset);
    const { id } = ownStyle(preset);
    keepStartingStyle(id);
    const project = startWith(fresh(), await startingStyle());
    expect(project).toMatchObject({
      aspect: "16:9",
      fontSize: 4,
      captionStyle: "glow",
      handle: "@channel",
    });
    expect(projectSchema.safeParse(project).success).toBe(true);
    expect(captionSpan(project)).toEqual(
      captionSpan({ ...project, aspect: "16:9", fontSize: 4 }),
    );
    // Whoever deletes it goes back to how projects usually start.
    await deleteBrand(preset.id);
    expect(await startingStyle()).toBeUndefined();
  });

  it("leaves the layout of a recording alone", () => {
    const take = {
      kind: "both",
      name: "Tutorial",
      cameraAt: 0.6154,
      file: { name: "tutorial.webm" },
    } as const;
    const source = { duration: 60, width: 2340, height: 900 };
    const usual = recordedProject(source, take);
    const styled = startWith(usual, ownStyle(channel({ aspect: "1:1" })));
    expect(styled).toMatchObject({
      aspect: "1:1",
      frameMode: "split",
      splitShape: usual.splitShape,
      cameraAt: 0.6154,
      handle: "@channel",
    });
    expect(styled.clips).toEqual(usual.clips);
  });

  it("still works where nothing can be remembered", async () => {
    vi.stubGlobal("localStorage", undefined);
    expect(readStartingStyle()).toBe(USUAL_STYLE);
    expect(() => keepStartingStyle("podcast")).not.toThrow();
    expect(await startingStyle()).toBeUndefined();
  });
});

describe("captions that arrive after their style", () => {
  const cues = [
    { id: "a", start: 0, end: 4, text: "The biggest mistake was money." },
    { id: "b", start: 4, end: 6, text: "I see.", keywords: ["see"] },
  ];
  it("get key words and emoji where the style shows them", () => {
    const [first, second] = emphasizeNew(
      { ...fresh(), captionKeywords: true },
      cues,
    );
    expect(first.keywords?.length).toBeGreaterThan(0);
    expect(second).toEqual(cues[1]);
    const clip = {
      id: "c",
      title: "C",
      start: 0,
      end: 5,
      appearance: { captionEmoji: true },
    };
    expect(
      emphasizeNew({ ...fresh(), clips: [clip] }, cues)[0].emoji,
    ).toBeTruthy();
  });
  it("stay as they are in any other style", () => {
    expect(emphasizeNew(fresh(), cues)).toBe(cues);
  });
});
