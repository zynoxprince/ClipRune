import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Joining } from "../src/lib/join-sources";
import type { SourceFile } from "../src/lib/source-file";
import type { Project } from "../src/lib/types";

const readSourceFile = vi.hoisted(() => vi.fn());
const joinSources = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/source-file", async (original) => ({
  ...(await original<typeof import("../src/lib/source-file")>()),
  readSourceFile,
}));
vi.mock("../src/lib/join-sources", () => ({ joinSources }));

import { addedSounds } from "../src/lib/clip-sounds";
import { filesOf, joinAgain, joinedProject } from "../src/lib/joined-project";
import { projectSchema } from "../src/lib/project-schema";

const media = (type = "video/mp4") => new Blob(["joined"], { type });
type Named = SourceFile & { name: string };
const file = (
  name: string,
  duration: number,
  facts: Partial<SourceFile> = {},
): Named => ({
  name,
  media: media(),
  duration,
  width: 1920,
  height: 1080,
  ...facts,
});
const joined = (facts: Partial<SourceFile> = {}): SourceFile => ({
  media: media(),
  duration: 12.02,
  width: 1920,
  height: 1080,
  ...facts,
});
const ranges = ({ clips }: Project) =>
  clips.map(({ start, end, title }) => [start, end, title]);

describe("a project of several files", () => {
  const files = [
    file("Beach 1.mp4", 4),
    file("Beach 2.mp4", 3.0334),
    file("Beach 3.mp4", 4.966),
  ];

  it("knows where each of them is, and has a clip of it", () => {
    const project = joinedProject(joined(), files, "each");
    expect(project).toMatchObject({
      name: "Beach",
      fileName: "Beach.mp4",
      width: 1920,
      height: 1080,
      // Not the moment of silence that encoders add.
      duration: 12,
      parts: [
        { name: "Beach 1.mp4", start: 0 },
        { name: "Beach 2.mp4", start: 4 },
        { name: "Beach 3.mp4", start: 7.034 },
      ],
    });
    expect(ranges(project)).toEqual([
      [0, 3.999, "Beach 1"],
      [4, 7.033, "Beach 2"],
      [7.034, 12, "Beach 3"],
    ]);
    expect(projectSchema.parse(JSON.parse(JSON.stringify(project)))).toEqual(
      JSON.parse(JSON.stringify(project)),
    );
  });

  it("has the chapters of its files, or their names", () => {
    const chapters = [
      { time: 0, title: "Start" },
      { time: 2, title: "The boss fight" },
    ];
    const marked = [files[0], { ...files[1], chapters }, files[2]];
    const project = joinedProject(joined(), marked, "all");
    expect(project.chapters?.map(({ time, title }) => [time, title])).toEqual([
      [0, "Beach 1"],
      [4, "Start"],
      [6, "The boss fight"],
      [7.034, "Beach 3"],
    ]);
    expect(projectSchema.safeParse(project).success).toBe(true);
    expect(joinedProject(joined(), files, "all")).not.toHaveProperty(
      "chapters",
    );
  });

  it("has nothing after the end of its file", () => {
    const short = joinedProject(joined({ duration: 11.98 }), files, "each");
    expect(short.duration).toBe(11.98);
    expect(short.clips[2].end).toBe(11.98);
  });

  it("can have one clip of all of them", () => {
    const project = joinedProject(joined(), files, "all");
    expect(ranges(project)).toEqual([[0, 12, "Beach"]]);
    expect(project.parts).toHaveLength(3);
    expect(project).not.toHaveProperty("transition");
    expect(
      joinedProject(joined(), files, "all", { transition: "none" }),
    ).not.toHaveProperty("transition");
    const faded = joinedProject(joined(), files, "all", { transition: "fade" });
    expect(faded.transition).toBe("fade");
    expect(faded).not.toHaveProperty("soundFor");
    expect(projectSchema.safeParse(faded).success).toBe(true);
    const heard = joinedProject(joined(), files, "all", { sound: true });
    expect(heard.soundFor).toEqual(["jumps"]);
    expect(addedSounds(heard, heard.clips[0])).toMatchObject([
      { sound: "whoosh", time: heard.parts![1].start },
      { sound: "whoosh", time: heard.parts![2].start },
    ]);
  });

  it("has no clip of all of them if nobody could export that", () => {
    const long = [file("Talk 1.mp4", 1200), file("Talk 2.mp4", 1200)];
    const source = joined({ duration: 2400 });
    expect(joinedProject(source, long, "all").clips).toEqual([]);
    expect(
      joinedProject(source, long, "all", { transition: "fade" }).transition,
    ).toBe("fade");
    expect(joinedProject(source, long, "each").clips).toHaveLength(2);
  });

  it("is shown as a whole if all of them are recorded screens", () => {
    const screens = [
      file("Screen Recording 2026-12-20 at 10.15.42.mov", 4),
      file("Screen Recording 2026-12-20 at 10.20.01.mov", 8),
    ];
    const project = joinedProject(joined(), screens, "each");
    expect(project).toMatchObject({ screenOnly: true, frameMode: "fit" });
    expect(ranges(project).map(([, , title]) => title)).toEqual([
      "Clip 1",
      "Clip 2",
    ]);
    const mixed = joinedProject(joined(), [screens[0], files[0]], "each");
    expect(mixed.screenOnly).toBeUndefined();
    expect(mixed.frameMode).toBeUndefined();
  });

  it("has the picture and the titles that podcasts bring", () => {
    const sound = { audioOnly: true, width: 1000, height: 1000 };
    const cover = "data:image/png;base64,iVBORw0KGgo=";
    const podcast = [
      file("ep1.mp3", 6, { ...sound, title: "The beginning" }),
      file("ep2.mp3", 6, { ...sound, width: 1400, artwork: cover }),
    ];
    const project = joinedProject(
      joined({ ...sound, media: media("video/webm") }),
      podcast,
      "each",
    );
    expect(project).toMatchObject({
      audioOnly: true,
      artwork: cover,
      width: 1400,
      frameMode: "card",
    });
    expect(project.fileName).toMatch(/\.webm$/);
    expect(ranges(project).map(([, , title]) => title)).toEqual([
      "The beginning",
      "ep2",
    ]);
  });

  it("keeps names that are longer than any that it may store", () => {
    const long = `${"Nobody reads this ".repeat(40)}.mp4`;
    const project = joinedProject(
      joined(),
      [file(long, 6), file(long, 6)],
      "each",
    );
    expect(projectSchema.safeParse(project).error).toBeUndefined();
  });
});

describe("the files of a project, in words", () => {
  const named = (...names: string[]) =>
    filesOf(names.map((name, start) => ({ name, start })));

  it("are all there, unless that gets too long", () => {
    expect(named("a.mp4", "b.mp4")).toBe("a.mp4 and b.mp4");
    expect(named("a", "b", "c", "d")).toBe("a, b, c, and d");
    expect(named("a", "b", "c", "d", "e")).toBe("a, b, c, and 2 more");
  });
});

describe("attaching the files of a project again", () => {
  const project = joinedProject(
    joined({ duration: 12 }),
    [
      file("Beach 1.mp4", 4),
      file("Beach 2.mp4", 3.0334),
      file("Beach 3.mp4", 4.966),
    ],
    "each",
  );
  /** What is in the files that somebody chooses, by their names. */
  let contents: Record<string, Partial<SourceFile>>;
  /** Who waits for one of them, if it has to be converted. */
  const waits = ({ name }: File) => {
    const { signal } = new AbortController();
    return { signal, onProgress: vi.fn(), name };
  };
  const attach = (
    names = Object.keys(contents),
    signal = new AbortController().signal,
  ) =>
    joinAgain(
      names.map((name) => new File([name], name)),
      project,
      { signal, onProgress: vi.fn(), converting: waits },
    );
  const order = () =>
    joinSources.mock.calls[0][0].map(({ name, part }: Joining) => [
      name,
      part?.duration,
    ]);

  beforeEach(() => {
    contents = {
      "Beach 1.mp4": { duration: 4 },
      "Beach 2.mp4": { duration: 3.0334 },
      "Beach 3.mp4": { duration: 4.966 },
    };
    joinSources.mockReset().mockResolvedValue(new Blob(["all of them"]));
    readSourceFile.mockReset().mockImplementation(async (blob: Blob) => ({
      media: blob,
      width: 1920,
      height: 1080,
      duration: 12,
      ...(blob instanceof File ? contents[blob.name] : {}),
    }));
  });

  it("puts them where they were, in whatever order they come", async () => {
    const source = await attach(["Beach 3.mp4", "Beach 1.mp4", "Beach 2.mp4"]);
    expect(order()).toEqual([
      ["Beach 1.mp4", 4],
      ["Beach 2.mp4", 3.034],
      ["Beach 3.mp4", 4.966],
    ]);
    expect(await source.media.text()).toBe("all of them");
  });

  it("lets somebody wait for each of them, but not for the result", async () => {
    await attach();
    const waiting = readSourceFile.mock.calls.map(([, waits]) => waits?.name);
    expect(waiting).toEqual([
      ...["Beach 1.mp4", "Beach 2.mp4", "Beach 3.mp4"],
      // ClipRune has just made this one, so anybody can read it.
      undefined,
    ]);
  });

  it("keeps the lengths that everything in the project relies on", async () => {
    // Another browser measures a little differently.
    contents["Beach 1.mp4"].duration = 4.06;
    contents["Beach 3.mp4"].duration = 4.9;
    await attach();
    expect(order().map(([, duration]: [string, number]) => duration)).toEqual([
      4, 3.034, 4.966,
    ]);
  });

  it("recognizes one that has another name by its length", async () => {
    contents = {
      "A walk.mp4": { duration: 3 },
      "Beach 1.mp4": { duration: 4 },
      "Beach 3.mp4": { duration: 5 },
    };
    await attach();
    expect(order().map(([name]: [string]) => name)).toEqual([
      "Beach 1.mp4",
      "A walk.mp4",
      "Beach 3.mp4",
    ]);
  });

  it("does not give the place of one file to another", async () => {
    // Both are as long as the third part, but one of them is known by its name.
    contents = {
      "Beach 3.mp4": { duration: 4.5 },
      "Aaa.mp4": { duration: 4.4 },
      "Beach 2.mp4": { duration: 3 },
    };
    await attach();
    expect(order().map(([name]: [string]) => name)).toEqual([
      "Aaa.mp4",
      "Beach 2.mp4",
      "Beach 3.mp4",
    ]);
  });

  it("wants all of them", async () => {
    await expect(attach(["Beach 1.mp4", "Beach 2.mp4"])).rejects.toThrow(
      "Choose all 3 files that this project was made of: Beach 1.mp4, Beach 2.mp4, and Beach 3.mp4.",
    );
    expect(readSourceFile).not.toHaveBeenCalled();
  });

  it("says which one is missing", async () => {
    contents["Beach 2.mp4"].duration = 30;
    await expect(attach()).rejects.toThrow(
      "None of these files is like “Beach 2.mp4”. Choose the ones that this project was made of.",
    );
    contents["Beach 2.mp4"] = { duration: 3.0334, audioOnly: true };
    await expect(attach()).rejects.toThrow("“Beach 2.mp4”");
    expect(joinSources).not.toHaveBeenCalled();
  });

  it("stops when nobody waits for it anymore", async () => {
    const controller = new AbortController();
    readSourceFile.mockImplementation(async (blob: Blob) => {
      controller.abort();
      return { media: blob, width: 1920, height: 1080, duration: 4 };
    });
    await expect(attach(undefined, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(readSourceFile).toHaveBeenCalledTimes(1);
  });
});
