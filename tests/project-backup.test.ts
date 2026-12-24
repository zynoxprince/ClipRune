import { describe, expect, it, vi } from "vitest";
import { demoProject } from "../src/lib/demo";
import {
  encodedProjectBytes,
  MAX_PROJECT_BACKUP_BYTES,
  parseProjectBackup,
  projectBackupError,
  serializeProjectBackup,
} from "../src/lib/project-backup";
import { PROJECT_LIMITS } from "../src/lib/project-limits";
import {
  createProject,
  type Bleep,
  type Chapter,
  type Clip,
  type ClipSound,
  type Project,
  type TextOverlay,
} from "../src/lib/types";

const actualBytes = (project: Project) =>
  new TextEncoder().encode(JSON.stringify(project)).byteLength;
const wave = { peaks: [1], duration: 72 };

describe("portable project backups", () => {
  it("counts JSON escaping, Unicode, lone surrogates, and optional fields exactly", () => {
    for (const text of [
      "plain text",
      'Quotes: " \\ \n\t\r\b\f\u0000\u001f',
      "字幕 · مرحبا · नमस्ते · 👩🏽‍💻",
      "\ud800 incomplete \udfff",
      "\u2028\u2029",
    ]) {
      const project: Project = {
        ...demoProject(),
        name: text,
        cropY: undefined,
        cues: [{ id: text, start: 0, end: 2.5, text }],
        clips: [
          {
            id: "clip",
            title: text,
            start: 0,
            end: 2.5,
            score: undefined,
            appearance: { aspect: "1:1", cropY: 0, fontSize: undefined },
          },
        ],
        waveform: { duration: 72, peaks: [0, 1, 0.3, 1e-7] },
        demo: false,
      };
      expect(encodedProjectBytes(project)).toBe(actualBytes(project));
    }
  });

  it("reuses unchanged histories while accurately counting immutable edits", () => {
    const readFocus = vi.fn(() => "A detailed focus, 字幕 included");
    const run = {
      id: "run",
      createdAt: 1,
      model: "test/model",
      status: "complete" as const,
      get focus() {
        return readFocus();
      },
      minDuration: 1,
      maxDuration: 60,
      count: 1,
      clips: [],
    };
    const initial = { ...demoProject(), analyses: [run] };
    const initialBytes = actualBytes(initial);
    readFocus.mockClear();
    expect(encodedProjectBytes(initial)).toBe(initialBytes);
    expect(readFocus).toHaveBeenCalledTimes(1);
    const changed = { ...initial, name: `${initial.name} — edited` };
    expect(encodedProjectBytes(changed)).toBe(
      initialBytes + new TextEncoder().encode(" — edited").byteLength,
    );
    expect(readFocus).toHaveBeenCalledTimes(1);

    const revisedRun = { ...run, focus: "Changed focus" };
    const revised = { ...changed, analyses: [revisedRun] };
    expect(encodedProjectBytes(revised)).toBe(actualBytes(revised));
    expect(encodedProjectBytes(initial)).toBe(initialBytes);
  });

  it("round-trips the complete project, including per-clip styles and AI results", async () => {
    const project: Project = {
      ...demoProject(),
      analyses: [
        {
          id: "analysis",
          createdAt: 1,
          model: "test/model",
          status: "complete",
          focus: "Useful moments",
          minDuration: 10,
          maxDuration: 60,
          count: 1,
          clips: [demoProject().clips[0]],
          usage: { promptTokens: 120, completionTokens: 40, cost: 0.0001 },
        },
      ],
      translations: [
        {
          id: "translation",
          createdAt: 1,
          model: "test/model",
          language: "Japanese",
          status: "complete",
          source: [{ id: "cue", start: 0, end: 2, text: "Hello" }],
          translated: [{ id: "cue", text: "こんにちは" }],
          cost: 0.01,
        },
      ],
      clips: [
        {
          ...demoProject().clips[0],
          appearance: { aspect: "1:1", captionStyle: "clean", cropY: 30 },
        },
      ],
      waveform: { peaks: [0, 0.2, 0.8, 1], duration: 72 },
    };
    const json = serializeProjectBackup(project);
    expect(new Blob([json]).size).toBe(encodedProjectBytes(project));
    expect(json).not.toContain("\n");
    expect(await parseProjectBackup(new Blob([json]))).toEqual(project);
    expect(project.analyses![0].usage!.cost).toBe(0.0001);
  });

  it("round-trips a recording with its cover art, card and wave", async () => {
    const project: Project = {
      ...createProject("Night shift", 72, "show.mp3", 900, 600),
      audioOnly: true,
      artwork: "data:image/jpeg;base64,/9j/4AAQ",
      frameMode: "card",
      cardShape: "source",
      cardSize: 130,
      cardPosition: 40,
      waveStyle: "memo",
      waveColor: "accent",
      waveSize: 20,
      wavePosition: 70.5,
      waveform: { peaks: [1], duration: 72, levels: "A8/+z" },
      clips: [
        {
          ...{ id: "one", title: "One", start: 0, end: 20 },
          appearance: { waveStyle: "none", waveColor: "#ff0000" },
        },
      ],
    };
    const backup = new Blob([serializeProjectBackup(project)]);
    expect(await parseProjectBackup(backup)).toEqual(project);
  });

  it("keeps the texts on a clip, and takes none that cannot be drawn", async () => {
    const [clip, ...others] = demoProject().clips;
    const text: TextOverlay = {
      ...{ id: "a", start: 1, end: 3.5, text: "Zeile 1\nالسطر ٢ 🔥" },
      ...{ x: 50, y: 12.5, size: 7.5, style: "outline", color: "accent" },
      ...{ font: "marker", align: "left", angle: -12, animation: "type" },
    };
    const sticker: TextOverlay = {
      ...{ id: "b", start: 0, end: 90, text: "🔥", x: 0, y: 100, size: 70 },
      ...{ style: "shadow", color: "#ffffff" },
    };
    const project: Project = {
      ...demoProject(),
      clips: [{ ...clip, texts: [text, sticker] }, ...others],
    };
    const back = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    expect(await back(project)).toEqual(project);
    expect("texts" in (await back(demoProject())).clips[0]).toBe(false);
    const wrong: Record<string, unknown>[] = [
      { end: 1 },
      { start: -1 },
      { x: 101 },
      { size: 0 },
      { size: 71 },
      { color: "url(#a)" },
      { style: "fire" },
      { font: "comic-sans" },
      { angle: 200 },
      { animation: "explode" },
      { text: "x".repeat(301) },
      { text: undefined },
    ];
    for (const changes of wrong)
      await expect(
        back({
          ...project,
          clips: [{ ...clip, texts: [{ ...text, ...changes }] }],
        }),
        JSON.stringify(changes),
      ).rejects.toThrow();
    const many = Array.from({ length: 101 }, () => text);
    await expect(
      back({ ...project, clips: [{ ...clip, texts: many }] }),
    ).rejects.toThrow();
  });

  it("keeps the sounds of a clip, and takes none that nobody knows", async () => {
    const [clip, ...others] = demoProject().clips;
    const sounds: ClipSound[] = [
      { id: "a", time: 3, sound: "whoosh" },
      { id: "b", time: 4.25, sound: "typing", volume: 120, seconds: 0.8 },
      { id: "c", time: 9, sound: { id: "own", name: "Our jingle" } },
    ];
    const project: Project = {
      ...demoProject(),
      soundFor: ["jumps", "texts"],
      soundVolume: 70,
      clips: [
        { ...clip, sounds, appearance: { soundFor: [], soundVolume: 30 } },
        ...others,
      ],
    };
    const back = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    expect(await back(project)).toEqual(project);
    expect("sounds" in (await back(demoProject())).clips[0]).toBe(false);
    const wrong: Record<string, unknown>[] = [
      { sound: "vuvuzela" },
      { sound: { id: "", name: "Nothing" } },
      { sound: undefined },
      { time: -1 },
      { volume: 900 },
      { seconds: 0 },
    ];
    for (const changes of wrong)
      await expect(
        back({
          ...project,
          clips: [{ ...clip, sounds: [{ ...sounds[0], ...changes }] }],
        }),
        JSON.stringify(changes),
      ).rejects.toThrow();
    const many = Array.from({ length: 201 }, () => sounds[0]);
    for (const changes of [
      { clips: [{ ...clip, sounds: many }] },
      { soundFor: ["everything"] },
      { soundVolume: 101 },
    ])
      await expect(back({ ...project, ...changes })).rejects.toThrow();
  });

  it("keeps which part of a video is over a clip, and takes none without any", async () => {
    const made = createProject("Travel", 60, "talk.mp4", 1920, 1080);
    const place = { start: 1, end: 6, prompt: "Waves", own: true };
    const project: Project = {
      ...made,
      broll: [
        { id: "a", ...place, film: { seconds: 12.5, from: 3.25 } },
        { id: "b", ...place, film: { seconds: 0.4 } },
        { id: "c", ...place },
        { id: "d", ...place, film: { seconds: 9, from: 1, volume: 35 } },
      ],
    };
    const restore = (project: unknown) =>
      parseProjectBackup(new Blob([JSON.stringify(project)]));
    expect(await restore(project)).toEqual(project);
    expect(encodedProjectBytes(project)).toBe(actualBytes(project));
    for (const film of [
      { seconds: 0 },
      { seconds: -1 },
      { from: 2 },
      { seconds: 5, from: 5 },
      { seconds: 5, from: -1 },
      { seconds: 100_000 },
      { seconds: 5, volume: 101 },
      { seconds: 5, volume: -1 },
      "waves.mp4",
    ])
      await expect(
        restore({ ...made, broll: [{ id: "a", ...place, film }] }),
      ).rejects.toThrow();
  });

  it("keeps what the video is about from when on", async () => {
    const project = demoProject();
    const back = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    const chapters: Chapter[] = [
      { id: "a", time: 0, title: "" },
      { id: "b", time: project.duration, title: "x".repeat(200) },
    ];
    expect(await back({ ...project, chapters })).toEqual({
      ...project,
      chapters,
    });
    // A project without any is written the way it always was.
    expect("chapters" in (await back(project))).toBe(false);
    for (const wrong of [
      { time: -1 },
      { time: project.duration + 1 },
      { title: "x".repeat(201) },
      { title: undefined },
    ])
      await expect(
        back({ ...project, chapters: [{ ...chapters[0], ...wrong }] }),
      ).rejects.toThrow();
  });

  it("keeps which words nobody gets to hear", async () => {
    const [clip, ...others] = demoProject().clips;
    const bleeps: Bleep[] = [
      { id: "a", start: 3, end: 3.4 },
      { id: "b", start: 8, end: 8.6, of: [8.1, 8.4], text: "Anna" },
      { id: "c", start: 12, end: 12.2, off: true },
    ];
    const project: Project = {
      ...demoProject(),
      bleeps,
      bleep: "strong",
      bleepList: ["Anna", "Acme Corp"],
      bleepSound: "silence",
      clips: [
        { ...clip, appearance: { bleep: "keep", bleepShown: true } },
        ...others,
      ],
    };
    const back = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    expect(await back(project)).toEqual(project);
    expect("bleeps" in (await back(demoProject()))).toBe(false);
    const [first] = bleeps;
    const wrong: Record<string, unknown>[] = [
      { end: 3 },
      { start: -1 },
      { of: [3] },
      { of: [4, 3] },
      { text: "x".repeat(301) },
      { off: false },
    ];
    for (const changes of wrong)
      await expect(
        back({ ...project, bleeps: [{ ...first, ...changes }] }),
        JSON.stringify(changes),
      ).rejects.toThrow();
    for (const changes of [
      { bleeps: Array.from({ length: 2001 }, () => first) },
      { bleep: "everything" },
      { bleepList: Array.from({ length: 201 }, () => "word") },
      { bleepList: ["x".repeat(61)] },
      { bleepSound: "moo" },
    ])
      await expect(back({ ...project, ...changes })).rejects.toThrow();
  });

  it("keeps what captions say in other languages, and how that looks", async () => {
    const [clip, ...others] = demoProject().clips;
    const [first, ...rest] = demoProject().cues;
    const project: Project = {
      ...demoProject(),
      captionLanguage: "Hinglish",
      captionSecond: "original",
      captionSecondSize: 75,
      captionSecondColor: "accent",
      cues: [
        { ...first, translated: { Hinglish: "Namaste", Spanish: "Hola " } },
        ...rest,
      ],
      clips: [
        {
          ...clip,
          appearance: {
            ...{ captionLanguage: "original", captionSecond: "none" },
            captionSecondColor: "#ffd166",
          },
        },
        ...others,
      ],
    };
    const back = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    expect(await back(project)).toEqual(project);
    expect("translated" in (await back(demoProject())).cues[0]).toBe(false);
    const wrong: Record<string, unknown>[] = [
      { Klingon: "nuqneH" },
      { Spanish: "" },
      { Spanish: 5 },
      { original: "Hello" },
    ];
    for (const translated of wrong)
      await expect(
        back({ ...project, cues: [{ ...first, translated }] }),
        JSON.stringify(translated),
      ).rejects.toThrow();
    for (const changes of [
      { captionLanguage: "none" },
      { captionLanguage: "Klingon" },
      { captionSecond: "" },
      { captionSecondSize: 19 },
      { captionSecondSize: 101 },
      { captionSecondColor: "red" },
    ])
      await expect(
        back({ ...project, ...changes }),
        JSON.stringify(changes),
      ).rejects.toThrow();
  });

  it("keeps what is written on clips in other languages", async () => {
    const [clip, ...others] = demoProject().clips;
    const withWords = (translated: unknown) => ({
      ...demoProject(),
      clips: [{ ...clip, translated }, ...others],
    });
    const back = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    const words: Clip["translated"] = {
      Spanish: {
        headline: "Hola ",
        texts: { "text-1": "Mira", "text-2": "🔥" },
        post: { title: "Lee", caption: "", hashtags: ["uno"] },
      },
      Hinglish: { post: { caption: "Dekho" } },
      German: {},
    };
    const project = withWords(words);
    expect(await back(project)).toEqual(project);
    expect("translated" in (await back(demoProject())).clips[0]).toBe(false);
    const { headlineCharacters, textCharacters, textsPerClip } = PROJECT_LIMITS;
    const texts = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, at) => [at, "a"]));
    expect(
      (await back(withWords({ Spanish: { texts: texts(textsPerClip) } })))
        .clips[0].translated,
    ).toBeDefined();
    const wrong: unknown[] = [
      { Klingon: { headline: "nuqneH" } },
      { original: { headline: "Hello" } },
      { Spanish: "Hola" },
      { Spanish: { headline: "" } },
      { Spanish: { headline: "a".repeat(headlineCharacters + 1) } },
      { Spanish: { texts: { a: "" } } },
      { Spanish: { texts: { a: "a".repeat(textCharacters + 1) } } },
      { Spanish: { texts: texts(textsPerClip + 1) } },
      { Spanish: { texts: { ["a".repeat(81)]: "a" } } },
      { Spanish: { post: { hashtags: "uno" } } },
      { Spanish: { post: { title: 5 } } },
    ];
    for (const translated of wrong)
      await expect(
        back(withWords(translated)),
        JSON.stringify(translated).slice(0, 60),
      ).rejects.toThrow();
  });

  it("keeps how two views divide the frame, for all clips and for one", async () => {
    const [clip, ...others] = demoProject().clips;
    const project: Project = {
      ...demoProject(),
      frameMode: "split",
      splitShape: 1.7778,
      splitShape2: 0,
      clips: [
        {
          ...clip,
          appearance: {
            splitShape: "frame",
            splitCorner: "bottom-left",
            splitCornerSize: 45,
            splitCornerShape: "circle",
          },
        },
        ...others,
      ],
    };
    const back = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    expect(await back(project)).toEqual(project);
    expect("splitShape" in (await back(demoProject()))).toBe(false);
    const wrong: Record<string, unknown>[] = [
      { splitShape: -1 },
      { splitShape: "wide" },
      { splitShape2: 1e9 },
      { splitCorner: "middle" },
      { splitCornerSize: 100 },
      { splitCornerShape: "star" },
    ];
    for (const changes of wrong)
      await expect(
        back({ ...project, ...changes }),
        JSON.stringify(changes),
      ).rejects.toThrow();
  });

  it("keeps who talks, with names and colors", async () => {
    const [first, ...cues] = demoProject().cues;
    const project: Project = {
      ...demoProject(),
      cues: [{ ...first, speaker: 99 }, ...cues],
      speakers: [{ name: "Zoë" }, {}, { color: "#A1b2C3" }],
      captionSpeakers: true,
      captionNames: false,
    };
    const read = (from: object) =>
      parseProjectBackup(new Blob([JSON.stringify(from)]));
    expect(await read(project)).toEqual(project);
    for (const speakers of [
      [{ name: "x".repeat(61) }],
      [{ color: "red" }],
      Array(101).fill({}),
      ["Anna"],
    ])
      await expect(read({ ...project, speakers })).rejects.toThrow();
    const wrong = { ...project, cues: [{ ...first, speaker: 100 }] };
    await expect(read(wrong)).rejects.toThrow();
  });

  it("keeps the speed of a clip, and none where there was none", async () => {
    const [clip, ...others] = demoProject().clips;
    const project = { ...demoProject(), clips: [{ ...clip, speed: 1.25 }] };
    const back = async (from: Project) =>
      parseProjectBackup(new Blob([serializeProjectBackup(from)]));
    expect(await back(project)).toEqual(project);
    expect("speed" in (await back(demoProject())).clips[0]).toBe(false);
    for (const speed of [0, 0.4, 2.5, -1, "fast", null])
      await expect(
        parseProjectBackup(
          new Blob([
            JSON.stringify({
              ...project,
              clips: [{ ...clip, speed }, ...others],
            }),
          ]),
        ),
      ).rejects.toThrow();
  });

  it.each<[string, Record<string, unknown>]>([
    ["a picture from elsewhere", { artwork: "https://example.com/a.jpg" }],
    ["a picture that is a page", { artwork: "data:text/html;base64,AAAA" }],
    ["levels of something else", { waveform: { ...wave, levels: "a b" } }],
    ["a color that is code", { waveColor: "url(#a)" }],
    ["a wave of its own", { waveStyle: "fire" }],
    ["a card that is too big", { cardSize: 900 }],
    ["a card outside of the frame", { cardPosition: 120 }],
  ])("does not take %s", async (_, changes) => {
    const project = { ...demoProject(), ...changes };
    await expect(
      parseProjectBackup(new Blob([JSON.stringify(project)])),
    ).rejects.toThrow();
  });

  it("continues to read pretty legacy JSON, including a text-editor BOM", async () => {
    const project = demoProject();
    expect(
      await parseProjectBackup(
        new Blob(["\uFEFF", JSON.stringify(project, null, 2)]),
      ),
    ).toEqual(project);
  });

  it("preserves precise source-time crop tracks, empty overrides, history, and captions", async () => {
    const base = demoProject();
    const project: Project = {
      ...base,
      cropKeyframes: [
        { time: 0.0000001, x: 0.0000001, y: 99.9999999 },
        { time: 71.99999999, x: 83.125, y: 26.875 },
      ],
      cues: base.cues.map((cue, index) =>
        index === 0
          ? {
              ...cue,
              start: 0.0000001,
              end: 4.99999999,
              text: 'Precise framing: "字幕" · 👩🏽‍💻',
            }
          : cue,
      ),
      clips: [
        {
          ...base.clips[0],
          appearance: {
            cropKeyframes: [
              { time: 11.123456789, x: 12.3456789, y: 67.8912345 },
              { time: 34.99999999, x: 87.654321, y: 32.1098765 },
            ],
          },
        },
        { ...base.clips[1], appearance: { cropKeyframes: [] } },
        base.clips[2],
      ],
      analyses: [
        {
          id: "motion-analysis",
          createdAt: 1,
          model: "test/model",
          status: "complete",
          focus: "A moving subject",
          minDuration: 10,
          maxDuration: 30,
          count: 1,
          clips: [
            {
              ...base.clips[1],
              appearance: {
                cropKeyframes: [
                  { time: 35.00000001, x: 20, y: 70 },
                  { time: 52.123456789, x: 80, y: 30 },
                ],
              },
            },
          ],
        },
      ],
    };
    const json = serializeProjectBackup(project);
    expect(encodedProjectBytes(project)).toBe(actualBytes(project));
    expect(new Blob([json]).size).toBe(encodedProjectBytes(project));
    expect(json).not.toContain("\n");
    const restored = await parseProjectBackup(new Blob([json]));
    expect(restored).toEqual(project);
    expect(restored.clips[1].appearance?.cropKeyframes).toEqual([]);
    expect(restored.clips[2].appearance).toBeUndefined();
  });

  it("accepts the exact byte boundary and rejects an extra byte without truncating", async () => {
    const base = { ...demoProject(), fileName: "" };
    const project = {
      ...base,
      fileName: "x".repeat(MAX_PROJECT_BACKUP_BYTES - actualBytes(base)),
    };
    expect(encodedProjectBytes(project)).toBe(MAX_PROJECT_BACKUP_BYTES);
    expect(projectBackupError(project)).toBeUndefined();
    const json = serializeProjectBackup(project);
    expect(new Blob([json]).size).toBe(MAX_PROJECT_BACKUP_BYTES);
    expect((await parseProjectBackup(new Blob([json]))).fileName).toBe(
      project.fileName,
    );
    const over = { ...project, fileName: `${project.fileName}x` };
    expect(projectBackupError(over)).toContain("20 MB");
    expect(() => serializeProjectBackup(over)).toThrow("not been truncated");
    expect(over.fileName.length).toBe(project.fileName.length + 1);
  });

  it("keeps reserved AI result space unavailable to new edits", () => {
    const project = demoProject();
    const available = MAX_PROJECT_BACKUP_BYTES - encodedProjectBytes(project);
    expect(projectBackupError(project, available)).toBeUndefined();
    expect(projectBackupError(project, available + 1)).toContain(
      "reserved for work",
    );
    for (const invalid of [-1, 0.5, Infinity, NaN])
      expect(() => projectBackupError(project, invalid)).toThrow(
        "nonnegative byte count",
      );
  });

  it("rejects aggregate caption data even when every individual cue fits its limit", () => {
    const text = "x".repeat(20_000);
    const project = {
      ...demoProject(),
      cues: Array.from({ length: 1_001 }, (_, i) => ({
        id: `cue-${i}`,
        start: 0,
        end: 1,
        text,
      })),
    };
    expect(projectBackupError(project)).toContain("20 MB");
    expect(() => serializeProjectBackup(project)).toThrow("not been truncated");
    expect(project.cues).toHaveLength(1_001);
    expect(project.cues.at(-1)!.text).toBe(text);
  });

  it("rejects an oversized file before reading or parsing its contents", async () => {
    const text = vi.fn(async () => JSON.stringify(demoProject()));
    const file = {
      size: MAX_PROJECT_BACKUP_BYTES + 1,
      text,
    } as unknown as Blob;
    await expect(parseProjectBackup(file)).rejects.toThrow("20 MB or smaller");
    expect(text).not.toHaveBeenCalled();
  });

  it("reports malformed JSON separately from invalid project contents", async () => {
    await expect(parseProjectBackup(new Blob(["not JSON"]))).rejects.toThrow(
      "not a valid ClipRune project JSON",
    );
    await expect(
      parseProjectBackup(new Blob([JSON.stringify({ name: "Missing data" })])),
    ).rejects.toThrow("invalid ClipRune project data");
    const invalid = { ...demoProject(), duration: 0 };
    expect(() => serializeProjectBackup(invalid)).toThrow("cannot be restored");
  });

  it("verifies actual export bytes even if an external caller mutates cached data", () => {
    const project = demoProject();
    expect(encodedProjectBytes(project)).toBeLessThan(MAX_PROJECT_BACKUP_BYTES);
    project.fileName = "x".repeat(MAX_PROJECT_BACKUP_BYTES);
    expect(() => serializeProjectBackup(project)).toThrow("not been truncated");
  });
});
