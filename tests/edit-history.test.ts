import { describe, expect, it } from "vitest";
import { applyAppearance } from "../src/lib/appearance";
import { demoProject } from "../src/lib/demo";
import {
  continuesEdit,
  editSignature,
  EDIT_BURST_MS,
  selectionAfter,
  stepTo,
  withinReach,
  type HistoryEntry,
} from "../src/lib/edit-history";
import { movesBack } from "../src/lib/moves";
import { rearranged } from "../src/lib/rearrange";
import {
  divideAt,
  keepAims,
  moveCard,
  movePicture,
  stopFollowing,
  zoomPanel,
  zoomTo,
} from "../src/lib/reframe";
import {
  createProject,
  type AnalysisRun,
  type Bleep,
  type Chapter,
  type Clip,
  type ClipSound,
  type Cue,
  type Project,
  type SplitPart,
  type TextOverlay,
  type TranslationRun,
} from "../src/lib/types";

const project = demoProject();
const withClip = (changes: Partial<Clip>, from: Project = project) => ({
  ...from,
  clips: from.clips.map((clip, i) =>
    i === 0 ? { ...clip, ...changes } : clip,
  ),
});
const withCue = (changes: Partial<Cue>, from: Project = project) => ({
  ...from,
  cues: from.cues.map((cue, i) => (i === 1 ? { ...cue, ...changes } : cue)),
});

describe("undo grouping", () => {
  it("keeps dragging the speed of a clip together", () => {
    const [clip] = project.clips;
    const slower = withClip({ speed: 1.2 });
    expect(editSignature(project, slower)).toBe(`clip:${clip.id}:speed`);
    expect(editSignature(slower, withClip({ speed: 1.25 }, slower))).toBe(
      `clip:${clip.id}:speed`,
    );
  });
  it("keeps trying what is behind people together, for each of its kinds", () => {
    const { id } = project.clips[0];
    const colored = applyAppearance(project, { behindPeople: "color" }, id);
    const changes = [{ behindColor: "#00b140" }, { behindStrength: 70 }];
    expect(
      changes.map((change) =>
        editSignature(colored, applyAppearance(colored, change, id)),
      ),
    ).toEqual([`clip:${id}:behindColor`, `clip:${id}:behindStrength`]);
    expect(editSignature(project, colored)).toBeNull();
    const always = applyAppearance(colored, { behindAlways: true }, id);
    expect(editSignature(colored, always)).toBeNull();
  });

  it("names every kind of gradual edit after what it changes", () => {
    const id = project.clips[0].id;
    expect(editSignature(project, { ...project, name: "New" })).toBe("name");
    expect(
      editSignature(project, applyAppearance(project, { fontSize: 7 })),
    ).toBe("fontSize");
    expect(
      editSignature(project, applyAppearance(project, { fontSize: 7 }, id)),
    ).toBe(`clip:${id}:fontSize`);
    expect(editSignature(project, withClip({ title: "T" }))).toBe(
      `clip:${id}:title`,
    );
    expect(editSignature(project, withCue({ text: "Edited" }))).toBe(
      `cue:${project.cues[1].id}:text`,
    );
  });
  it("keeps typing a translation together, and trying how it looks", () => {
    const id = project.cues[1].id;
    const typed = withCue({ translated: { Spanish: "H" } });
    const more = withCue({ translated: { Spanish: "Ho" } }, typed);
    expect(editSignature(project, typed)).toBe(`cue:${id}:translated`);
    expect(editSignature(typed, more)).toBe(`cue:${id}:translated`);
    const smaller = applyAppearance(project, { captionSecondSize: 50 });
    expect(editSignature(project, smaller)).toBe("captionSecondSize");
    const own = applyAppearance(project, { captionSecondColor: "#ffffff" });
    expect(editSignature(project, own)).toBe("captionSecondColor");
    // Choosing a language is a step of its own.
    const spanish = applyAppearance(project, { captionSecond: "Spanish" });
    expect(editSignature(project, spanish)).toBeNull();
  });
  it("keeps typing one title, text or post in another language together", () => {
    const { id } = project.clips[0];
    const written = (translated: Clip["translated"], from = project) =>
      withClip({ translated }, from);
    const post = { title: "Lee", caption: "Ya", hashtags: ["uno"] };
    const before = written({
      Spanish: { headline: "Hola", texts: { note: "Mira", other: "Ya" }, post },
      German: { headline: "Hallo" },
    });
    const { Spanish, German } = before.clips[0].translated!;
    const edit = (words: Clip["translated"]) =>
      editSignature(before, written(words, before));
    const texts = { ...Spanish!.texts, note: "Mira aquí" };
    expect(edit({ Spanish: { ...Spanish, headline: "Hola " }, German })).toBe(
      `clip:${id}:Spanish:headline`,
    );
    expect(edit({ Spanish, German: { headline: "Hall" } })).toBe(
      `clip:${id}:German:headline`,
    );
    expect(edit({ Spanish: { ...Spanish, texts }, German })).toBe(
      `clip:${id}:Spanish:text:note`,
    );
    const caption = { ...post, caption: "Ya mismo" };
    expect(edit({ Spanish: { ...Spanish, post: caption }, German })).toBe(
      `clip:${id}:Spanish:post:caption`,
    );
    // The first letter and the last one belong to it.
    expect(editSignature(project, written({ Hindi: { headline: "न" } }))).toBe(
      `clip:${id}:Hindi:headline`,
    );
    expect(edit({ Spanish })).toBe(`clip:${id}:German:headline`);
    // Whatever changes several of them is a step of its own.
    expect(
      edit({ Spanish: { ...Spanish, texts, headline: "Ay" }, German }),
    ).toBeNull();
    expect(edit(undefined)).toBeNull();
    expect(edit({ German })).toBeNull();
    // The very same words are no edit of any of them.
    expect(edit({ Spanish: { ...Spanish }, German })).toBeNull();
  });
  it("treats automatic cuts as part of moving a clip's edge", () => {
    const moved = withClip({ start: 1 });
    const cut = withClip({
      start: 1.1,
      cuts: [{ start: 3, end: 4, kind: "pause" }],
    });
    expect(editSignature(project, moved)).toBe(editSignature(moved, cut));
    expect(editSignature(project, withClip({ end: 9 }))).not.toBe(
      editSignature(project, moved),
    );
  });
  it("follows a crop drag that also clears an empty list of focus points", () => {
    const first = applyAppearance(project, { cropX: 40, cropKeyframes: [] });
    const second = applyAppearance(first, { cropX: 41, cropKeyframes: [] });
    expect(editSignature(project, first)).toBe("cropX");
    expect(editSignature(first, second)).toBe("cropX");
  });
  it("keeps moving one focus point together, including its first change", () => {
    const at = (x: number) =>
      applyAppearance(project, { cropKeyframes: [{ time: 2, x, y: 50 }] });
    expect(editSignature(project, at(10))).toBe("focus@2");
    expect(editSignature(at(10), at(20))).toBe("focus@2");
    const two = applyAppearance(project, {
      cropKeyframes: [
        { time: 2, x: 10, y: 50 },
        { time: 3, x: 10, y: 50 },
      ],
    });
    expect(editSignature(at(10), two)).toBe("focus@3");
    expect(editSignature(two, at(10))).toBeNull();
  });
  it("keeps one zoom together, whatever it takes along", () => {
    const { id } = project.clips[0];
    const own = applyAppearance(
      { ...project, demo: false, cropX: 20 },
      { cropKeyframes: [{ time: 2, x: 30, y: 50 }] },
      id,
    );
    const steps = [own, zoomTo(own, 120), zoomTo(zoomTo(own, 120), 140)];
    expect(steps[2].cropX).not.toBe(steps[1].cropX);
    expect(steps[2].clips[0].appearance).not.toEqual(
      steps[1].clips[0].appearance,
    );
    expect(editSignature(steps[0], steps[1])).toBe("cropZoom");
    expect(editSignature(steps[1], steps[2])).toBe("cropZoom");
    expect(editSignature(own, zoomTo(own, 120, id))).toBe(
      `clip:${id}:cropZoom`,
    );
  });
  it("keeps one zoom of a split screen together, for all of it or a half", () => {
    const split: Project = {
      ...{ ...project, demo: false, frameMode: "split", splitX: 30 },
      splitKeyframes: [
        {
          time: 0,
          parts: [
            { x: 20, y: 50, zoom: 200 },
            { x: 80, y: 50, zoom: 200 },
          ],
        },
      ],
    };
    const zoomed = [120, 140].map((zoom) => zoomTo(split, zoom));
    expect(zoomed[0].splitKeyframes).not.toEqual(split.splitKeyframes);
    expect(editSignature(split, zoomed[0])).toBe("cropZoom");
    expect(editSignature(zoomed[0], zoomed[1])).toBe("cropZoom");
    const still = { ...split, splitKeyframes: [] };
    const by = (from: Project, panel: 0 | 1, percent: number) =>
      applyAppearance(from, zoomPanel(from, panel, percent));
    const closer = by(still, 0, 150);
    expect(closer.splitX).not.toBe(still.splitX);
    expect(editSignature(still, closer)).toBe("splitZoom");
    expect(editSignature(closer, by(closer, 0, 170))).toBe("splitZoom");
    expect(editSignature(closer, by(closer, 1, 170))).toBe("splitZoom2");
  });
  it("keeps moving the line between two views together", () => {
    const { id } = project.clips[0];
    const split: Project = {
      ...{ ...project, demo: false, frameMode: "split", splitX: 30 },
      splitKeyframes: [
        {
          time: 0,
          parts: [
            { x: 20, y: 50, zoom: 200 },
            { x: 80, y: 50, zoom: 200 },
          ],
        },
      ],
    };
    const divide = (from: Project, percent: number, clipId?: string) => {
      const room = divideAt(from, percent);
      return keepAims(from, applyAppearance(from, room, clipId), clipId);
    };
    const steps = [30, 34, 38].map((percent) => divide(split, percent));
    expect(steps[1].splitKeyframes).not.toEqual(steps[0].splitKeyframes);
    expect(editSignature(steps[0], steps[1])).toBe("splitShape");
    expect(editSignature(steps[1], steps[2])).toBe("splitShape");
    const own = divide(split, 30, id);
    expect(editSignature(own, divide(own, 34, id))).toBe(
      `clip:${id}:splitShape`,
    );
    const corner = applyAppearance(split, { splitShape: "frame" });
    const bigger = applyAppearance(corner, { splitCornerSize: 40 });
    expect(editSignature(corner, bigger)).toBe("splitCornerSize");
    expect(
      editSignature(
        bigger,
        applyAppearance(bigger, { splitCorner: "top-left" }),
      ),
    ).toBeNull();
  });
  it("keeps dragging one half together, wherever it follows somebody", () => {
    const both = (time: number, x: number) => ({
      time,
      parts: [
        { x, y: 50, zoom: 200 },
        { x: 80, y: 50, zoom: 200 },
      ] as [SplitPart, SplitPart],
    });
    const split: Project = {
      ...{ ...project, demo: false, frameMode: "split" },
      splitKeyframes: [both(0, 20), both(4, 20), both(6, 40), both(9, 40)],
    };
    const drag = (from: Project, time: number, panel: 0 | 1, by = 0.05) =>
      applyAppearance(
        from,
        movePicture(from, { time, panel }, { x: by, y: 0 }),
      );
    const signed = (from: Project, time: number, panel: 0 | 1) => {
      const once = drag(from, time, panel);
      const twice = drag(once, time, panel);
      const first = editSignature(from, once);
      expect(first).not.toBeNull();
      expect(editSignature(once, twice)).toBe(first);
      return first;
    };
    // A stretch in which it stands still, all of it, and on its way.
    expect(signed(split, 2, 0)).toBe("focus@0,4");
    expect(signed(split, 5, 1)).toBe("focus@0,4,6,9");
    expect(signed(split, 5, 0)).toBe("focus@5");
    const aimed = applyAppearance(split, stopFollowing(split, 2));
    expect(editSignature(split, aimed)).toBeNull();
  });
  it("keeps moving a card together, which has its size from then on", () => {
    const { id } = project.clips[0];
    const card = applyAppearance(project, { frameMode: "card" });
    for (const clipId of [undefined, id]) {
      const steps = [card];
      for (const place of [40, 41])
        steps.push(
          applyAppearance(
            steps.at(-1)!,
            moveCard(steps.at(-1)!, place),
            clipId,
          ),
        );
      const signature = clipId ? `clip:${id}:cardPosition` : "cardPosition";
      expect(editSignature(steps[0], steps[1])).toBe(signature);
      expect(editSignature(steps[1], steps[2])).toBe(signature);
    }
    for (const setting of ["cardSize", "waveSize", "wavePosition"] as const)
      expect(
        editSignature(card, applyAppearance(card, { [setting]: 30 })),
      ).toBe(setting);
  });
  it("keeps moving a still stretch together, but not a new movement", () => {
    const at = (x: number, ...others: number[]) =>
      applyAppearance(project, {
        cropKeyframes: [
          { time: 1, x: 10, y: 50 },
          ...[2, 3, ...others].map((time) => ({ time, x, y: 50 })),
        ],
      });
    const drag = editSignature(at(20), at(30));
    expect(drag).toBe("focus@2,3");
    expect(editSignature(at(30), at(40))).toBe(drag);
    // Two points at once, or points that did not belong together.
    expect(editSignature(at(20), at(20, 4, 5))).toBeNull();
    const apart = applyAppearance(project, {
      cropKeyframes: [
        { time: 1, x: 60, y: 50 },
        { time: 2, x: 60, y: 50 },
        { time: 3, x: 20, y: 50 },
      ],
    });
    expect(editSignature(at(20), apart)).toBeNull();
  });
  it("keeps changing one picture together, but not adding or moving it", () => {
    const [a, b] = ["a", "b"].map((id, index) => ({
      id,
      start: index * 5,
      end: index * 5 + 3,
      prompt: id,
    }));
    const before = { ...project, broll: [a, b] };
    const after = (...broll: Project["broll"] & object) =>
      editSignature(before, { ...before, broll });
    expect(after(a, { ...b, end: 9 })).toBe("broll:b:end");
    expect(after({ ...a, x: 10 }, b)).toBe("broll:a:x");
    expect(after({ ...a, start: 1, end: 4 }, b)).toBeNull();
    expect(after({ ...a, fit: "half" }, b)).toBeNull();
    expect(after({ ...a, end: 2 }, { ...b, end: 9 })).toBeNull();
    // Looking for the moment where a video begins is one change.
    const film = { seconds: 9 };
    expect(
      editSignature(
        { ...project, broll: [{ ...a, film }, b] },
        { ...project, broll: [{ ...a, film: { ...film, from: 2 } }, b] },
      ),
    ).toBe("broll:a:film");
    expect(after(a)).toBeNull();
    expect(editSignature(project, before)).toBeNull();
  });
  it("keeps writing, dragging and turning one text together", () => {
    const text = (id: string, start: number): TextOverlay => ({
      ...{ id, start, end: start + 3, text: id, x: 50, y: 30, size: 6 },
      ...{ style: "box", color: "accent" },
    });
    const [a, b] = [text("a", 0), text("b", 1)];
    const before = withClip({ texts: [a, b] });
    const after = (...texts: TextOverlay[]) =>
      editSignature(before, withClip({ texts }, before));
    expect(after({ ...a, text: "ab" }, b)).toBe("text:a:text");
    expect(after(a, { ...b, x: 20, y: 60 })).toBe("text:b:x,y");
    expect(after({ ...a, angle: 5 }, b)).toBe("text:a:angle");
    expect(after({ ...a, size: 9 }, b)).toBe("text:a:size");
    expect(after({ ...a, end: 2 }, b)).toBe("text:a:end");
    // Choices, moves on the timeline and anything about two of them.
    expect(after({ ...a, style: "outline" }, b)).toBeNull();
    expect(after({ ...a, start: 1, end: 4 }, b)).toBeNull();
    expect(after({ ...a, text: "x" }, { ...b, text: "y" })).toBeNull();
    expect(after(a)).toBeNull();
    expect(editSignature(project, before)).toBeNull();
  });
  it("keeps moving one sound together, or trying how loud it should be", () => {
    const sounds: ClipSound[] = [
      { id: "a", time: 1, sound: "pop" },
      { id: "b", time: 2, sound: "ding" },
    ];
    const before = withClip({ sounds });
    const after = (...sounds: ClipSound[]) =>
      editSignature(before, withClip({ sounds }, before));
    const [a, b] = sounds;
    expect(after({ ...a, time: 1.5 }, b)).toBe("sound:a:time");
    expect(after(a, { ...b, volume: 70 })).toBe("sound:b:volume");
    expect(after(a, { ...b, seconds: 0.5 })).toBe("sound:b:seconds");
    expect(after(a, { ...b, sound: "boom" })).toBeNull();
    expect(after(a)).toBeNull();
    expect(editSignature(project, before)).toBeNull();
    expect(
      editSignature(before, applyAppearance(before, { soundVolume: 80 })),
    ).toBe(editSignature(before, applyAppearance(before, { soundVolume: 90 })));
    // Switching a kind of them on or off is a step for itself.
    expect(
      editSignature(before, applyAppearance(before, { soundFor: ["texts"] })),
    ).toBeNull();
  });
  it("keeps typing the title of a chapter together", () => {
    const [a, b] = [0, 5].map((time) => ({ id: `${time}`, time, title: "A" }));
    const before: Project = { ...project, chapters: [a, b] };
    const after = (...chapters: Chapter[]) =>
      editSignature(before, { ...before, chapters });
    expect(after(a, { ...b, title: "Ab" })).toBe("chapter:5:title");
    // Everything else is a step for itself.
    expect(after(a, { ...b, time: 6 })).toBeNull();
    expect(after(a, { ...b, time: 6, title: "Ab" })).toBeNull();
    expect(after({ ...a, title: "" }, { ...b, title: "Ab" })).toBeNull();
    expect(after(a)).toBeNull();
    expect(editSignature(project, before)).toBeNull();
  });
  it("keeps moving the edge of what is hidden together", () => {
    const [a, b] = [1, 5].map((start) => ({ id: `${start}`, start, end: 6 }));
    const before: Project = { ...project, bleeps: [a, b] };
    const after = (...bleeps: Bleep[]) =>
      editSignature(before, { ...before, bleeps });
    expect(after({ ...a, end: 7 }, b)).toBe("bleep:1");
    // The words that it is about are only written down with the first move.
    const of: Bleep["of"] = [5, 6];
    expect(after(a, { ...b, start: 4, of })).toBe("bleep:5");
    // One that a list has found becomes an entry of its own with that move.
    expect(after(a, b, { ...b, id: "c", start: 4, of })).toBe("bleep:c");
    expect(after(a)).toBeNull();
    expect(after(a, b, { ...b, id: "c" })).toBeNull();
    expect(after({ ...a, off: true }, b)).toBeNull();
    expect(after({ ...a, end: 7 }, { ...b, end: 8 })).toBeNull();
    // Somebody types a list of words, but switches the others on and off.
    const change = (changes: Partial<Project>) =>
      editSignature(before, applyAppearance(before, changes));
    expect(change({ bleepList: ["Ann"] })).toBe(
      change({ bleepList: ["Anna"] }),
    );
    expect(change({ bleepList: ["Ann"] })).not.toBeNull();
    expect(change({ bleep: "all" })).toBeNull();
  });
  it("keeps typing a name together, or trying colors for one person", () => {
    const before: Project = { ...project, speakers: [{ name: "Anna" }] };
    const after = (speakers: Project["speakers"], changes = {}) =>
      editSignature(before, { ...before, speakers, ...changes });
    expect(after([{ name: "Anna L" }])).toBe("speaker:0:name");
    // The first letter of a name, and deleting the last one.
    expect(after([{ name: "Anna" }, {}, { name: "B" }])).toBe("speaker:2:name");
    expect(after(undefined)).toBe("speaker:0:name");
    expect(after([{ name: "Anna", color: "#ffffff" }])).toBe("speaker:0:color");
    expect(after([{ name: "Ben", color: "#ffffff" }])).toBeNull();
    // Saying who talks, or joining two people, is one step for itself.
    const [first, ...rest] = project.cues;
    const cues = [{ ...first, speaker: 0 }, ...rest];
    expect(after([{ name: "Ben" }], { cues })).toBeNull();
    expect(after(before.speakers, { cues })).toBeNull();
  });
  it("treats the texts that follow an edge as part of moving it", () => {
    const [clip] = project.clips;
    const texts: TextOverlay[] = [
      {
        ...{ id: "a", start: clip.start, end: clip.start + 2, text: "a" },
        ...{ x: 50, y: 30, size: 6, style: "box", color: "accent" },
      },
    ];
    const before = withClip({ texts });
    const start = clip.start + 1;
    const moved = texts.map((item) => ({ ...item, start, end: start + 2 }));
    expect(
      editSignature(before, withClip({ start, texts: moved }, before)),
    ).toBe(`clip:${clip.id}:start`);
  });
  it("never groups choices, additions, removals or mixed edits", () => {
    const changes: Project[] = [
      applyAppearance(project, { aspect: "1:1" }),
      applyAppearance(project, { captionStyle: "clean" }),
      applyAppearance(project, { fontSize: 7, captionStyle: "clean" }),
      { ...project, clips: project.clips.slice(1) },
      {
        ...project,
        clips: [...project.clips, { ...project.clips[0], id: "x" }],
      },
      { ...project, cues: project.cues.slice(1) },
      withClip({ score: 1, title: "T" }),
      withCue({ keywords: ["x"] }),
      withCue({ text: "T" }, withClip({ title: "T" })),
      project,
    ];
    for (const after of changes)
      expect(editSignature(project, after)).toBeNull();
  });
  it("continues only the same edit, and only for a moment", () => {
    const mark = { signature: "fontSize", at: 1000 };
    expect(continuesEdit(mark, "fontSize", 1000 + EDIT_BURST_MS - 1)).toBe(
      true,
    );
    expect(continuesEdit(mark, "fontSize", 1000 + EDIT_BURST_MS)).toBe(false);
    expect(continuesEdit(mark, "cropX", 1001)).toBe(false);
    expect(continuesEdit(mark, null, 1001)).toBe(false);
    expect(continuesEdit(null, "fontSize", 0)).toBe(false);
  });
});

describe("the selected clip after undo and redo", () => {
  const [first, second, third] = project.clips.map((clip) => clip.id);
  const without = (id: string) => ({
    ...project,
    clips: project.clips.filter((clip) => clip.id !== id),
  });
  const at = (entry: Project, selectedId: string | null) => ({
    project: entry,
    selectedId,
  });
  it("selects a clip that comes back", () => {
    expect(
      selectionAfter(at(without(second), third), at(project, second), 60),
    ).toBe(second);
  });
  it("leaves the selection alone while the clip exists", () => {
    expect(selectionAfter(at(project, third), at(project, first), 12)).toBe(
      third,
    );
  });
  it("returns to the clip selected before one that is gone", () => {
    expect(
      selectionAfter(at(project, third), at(without(third), first), 60),
    ).toBe(first);
  });
  it("falls back to the clip at the playhead, then to any clip", () => {
    const rest = without(third);
    expect(selectionAfter(at(project, third), at(rest, null), 40)).toBe(second);
    expect(selectionAfter(at(project, third), at(rest, "lost"), 5)).toBe(first);
    expect(
      selectionAfter(
        at(project, third),
        at({ ...project, clips: [] }, null),
        5,
      ),
    ).toBeNull();
  });
});

describe("a step back or forward", () => {
  const run = { createdAt: 1, model: "a model", status: "complete" as const };
  const found = (id: string, start: number): AnalysisRun => ({
    ...run,
    ...{ id, focus: "", minDuration: 5, maxDuration: 30, count: 3 },
    clips: [{ id: `${id} clip`, title: id, start, end: start + 6 }],
  });
  const translated = (id: string, source: Cue[]): TranslationRun => ({
    ...run,
    ...{ id, language: "German", source },
    translated: source.map((cue) => ({ id: cue.id, text: "Hallo" })),
  });
  const cue = (id: string, start: number): Cue => ({
    ...{ id, start, end: start + 2, text: "Hello" },
  });
  const before: Project = {
    ...createProject("Talk", 10, "talk.mp4", 1920, 1080),
    cues: [cue("first", 1)],
    clips: [{ id: "a", title: "A", start: 0, end: 9 }],
  };
  const { id } = before;

  it("keeps what has been found out about the video since", () => {
    const waveform = { peaks: [0.1], duration: 10 };
    // Nobody was heard in the second one.
    const parts = [
      { name: "a.mp4", start: 0 },
      { name: "b.mp4", start: 5, speechless: true as const },
    ];
    const here: Project = {
      ...{ ...before, clips: [], name: "Changed", waveform, parts },
      ...{ analyses: [found("new", 2)], translations: [] },
      ...{ script: "What was read", fileName: "again.mp4", width: 1280 },
    };
    const back = stepTo({ project: before, selectedId: null }, here);
    expect(back).toMatchObject({
      ...{ id, name: "Talk", clips: before.clips, cues: before.cues },
      ...{ waveform, analyses: here.analyses, script: "What was read" },
      ...{ fileName: "again.mp4", width: 1280, parts },
    });
  });

  it("knows which file is there, whichever that was before", () => {
    const entry = (project: Project) => ({ project, selectedId: null });
    for (const kind of ["voiceOver", "separateSound"] as const) {
      const added = { [kind]: { bytes: 500 } };
      // Somebody has attached the original again since, or the one with more.
      const original = stepTo(entry({ ...before, ...added }), before);
      expect(original[kind]).toBeUndefined();
      expect(original.fileName).toBe(before.fileName);
      expect(
        stepTo(entry(before), { ...before, fileName: "over.mp4", ...added }),
      ).toMatchObject({ ...added, fileName: "over.mp4" });
      expect(stepTo(entry(before), before)).not.toHaveProperty(kind);
    }
  });

  it("undoes the choice of a picture for a recording", () => {
    const podcast = { ...before, audioOnly: true, width: 1000, height: 1000 };
    const here = { ...podcast, width: 1920, height: 1080, artwork: "data:," };
    expect(stepTo({ project: podcast, selectedId: null }, here)).toMatchObject({
      width: 1000,
      height: 1000,
    });
  });

  describe("to other videos", () => {
    const media = new Blob(["before"]);
    /** Another video of five seconds comes before the one that is there. */
    const { project: made, moves } = rearranged(
      before,
      [{ name: "intro.mp4", duration: 5 }, 0],
      {
        ...{ media: { type: "video/mp4", size: 1000 }, duration: 15 },
        ...{ width: 1920, height: 1080 },
      },
      "clips",
    );
    const entry: HistoryEntry = {
      ...{ project: before, selectedId: "a" },
      source: { media, moves: movesBack(moves) },
    };

    it("brings back everything that belongs to them", () => {
      const back = stepTo(entry, made);
      expect(back).toEqual({ ...before, updatedAt: back.updatedAt });
      expect(back.duration).toBe(10);
      expect(back.parts).toBeUndefined();
    });

    it("takes along what was found and written since, where that is then", () => {
      const here: Project = {
        ...made,
        cues: [cue("intro", 1), ...made.cues],
        analyses: [found("in the intro", 0), found("in the talk", 7)],
        translations: [
          translated("both", [cue("intro", 1), ...made.cues]),
          translated("intro", [cue("intro", 1)]),
        ],
        script: "What was read",
      };
      // What belonged to the intro had nowhere to go before that came in.
      const back = stepTo(entry, here);
      expect(back.cues).toBe(before.cues);
      expect(back.script).toBe("What was read");
      expect(back.analyses).toMatchObject([
        { id: "in the intro", clips: [{ start: 0, end: 1 }] },
        { id: "in the talk", clips: [{ start: 2, end: 8 }] },
      ]);
      expect(back.translations).toMatchObject([
        { id: "both", source: [{ id: "first", start: 1 }] },
      ]);
    });

    it("does not bring back anything twice", () => {
      const own = { analyses: [found("old", 2)] };
      const here = rearranged(
        { ...before, ...own },
        [{ name: "intro.mp4", duration: 5 }, 0],
        {
          ...{ media: { type: "video/mp4", size: 1000 }, duration: 15 },
          ...{ width: 1920, height: 1080 },
        },
      ).project;
      const back = stepTo(
        { ...entry, project: { ...before, ...own } },
        { ...here, analyses: [...here.analyses!, found("new", 7)] },
      );
      expect(back.analyses).toEqual([
        own.analyses[0],
        expect.objectContaining({ id: "new" }),
      ]);
    });

    it("keeps no more translations than a project can have", () => {
      const own = Array.from({ length: 9 }, (_, index) =>
        translated(`own ${index}`, before.cues),
      );
      const since = Array.from({ length: 3 }, (_, index) =>
        translated(`since ${index}`, made.cues),
      );
      const back = stepTo(
        { ...entry, project: { ...before, translations: own } },
        { ...made, translations: since },
      );
      expect(back.translations!.map(({ id }) => id)).toEqual([
        ...own.slice(2).map(({ id }) => id),
        ...since.map(({ id }) => id),
      ]);
    });
  });
});

describe("how far back somebody can go", () => {
  const GB = 1024 ** 3;
  const step = (name: string, bytes?: number): HistoryEntry => ({
    project: { ...project, name },
    selectedId: null,
    ...(bytes !== undefined && {
      source: {
        media: { size: bytes } as Blob,
        moves: { before: [], places: [] },
      },
    }),
  });
  const left = (...steps: HistoryEntry[]) =>
    withinReach(steps).map(({ project: { name } }) => name);

  it("is as far as the videos of before have room", () => {
    expect(left(step("a"), step("b", GB), step("c"), step("d", GB))).toEqual([
      ..."abcd",
    ]);
    // Nothing before a video that is gone can be reached anymore.
    expect(
      left(step("a"), step("b", 1.1 * GB), step("c"), step("d", GB), step("e")),
    ).toEqual([..."cde"]);
    expect(left(step("a", 3 * GB), step("b", 3 * GB))).toEqual(["b"]);
  });

  it("is always as far as the last change of them", () => {
    expect(left(step("a"), step("b", 7 * GB), step("c"))).toEqual([..."abc"]);
    expect(left(step("a"), step("b"))).toEqual(["a", "b"]);
    expect(left()).toEqual([]);
  });
});
