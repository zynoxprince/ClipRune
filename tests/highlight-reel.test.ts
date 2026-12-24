import { describe, expect, it } from "vitest";
import { applyAppearance, projectForClip } from "@/lib/appearance";
import { cropFocusAtTime, cropKeyframesError } from "@/lib/crop-motion";
import { keptRanges, momentsOf, outputDuration } from "@/lib/cuts";
import { frameRect } from "@/lib/framing";
import { cropRect } from "@/lib/pictures";
import { isReel, makeReel, planReel, reelSeconds } from "@/lib/highlight-reel";
import { projectSchema } from "@/lib/project-schema";
import { frameSize } from "@/lib/reframe";
import { splitKeyframesError, splitPlaces } from "@/lib/split-view";
import type { Between } from "@/lib/transitions";
import {
  createProject,
  type Clip,
  type ClipSound,
  type Cue,
  type Project,
  type Scene,
  type TextOverlay,
} from "@/lib/types";
import { viewsAt } from "@/lib/views";

const LINES = [
  "Here is the biggest mistake people make with money.",
  "They wait for the perfect moment.",
  "I lost ten thousand dollars that way.",
  "And then we had some lunch, which was nice.",
  "Never let a good idea sleep for a year.",
  "That is why you should start today.",
];
/** An hour in which somebody says one line every five seconds. */
function talk(): Project {
  const cues = Array.from({ length: 720 }, (_, index): Cue => ({
    id: `cue${index}`,
    start: index * 5 + 0.5,
    end: index * 5 + 4.5,
    text: LINES[index % LINES.length],
  }));
  const clip = (id: string, start: number, end: number, score?: number) => ({
    id,
    title: `About ${id}`,
    start,
    end,
    score,
  });
  return {
    ...createProject("Talk", 3600, "talk.mp4", 1920, 1080),
    cues,
    clips: [
      clip("late", 3000, 3030, 60),
      clip("early", 60, 90, 90),
      clip("middle", 1200, 1260, 80),
    ],
  };
}
const make = (project: Project, seconds?: number, clips = project.clips) =>
  makeReel(project, planReel(project, clips, seconds), {
    id: "reel",
    transition: "fade",
    sound: false,
  })!;
/** The settings of a reel that goes from one moment to the next like this. */
const madeWith = (project: Project, between: Partial<Between>) =>
  makeReel(project, planReel(project, project.clips), {
    ...{ id: "reel", transition: "none", sound: false },
    ...between,
  })!.appearance;
const pairs = (clip: Clip) => keptRanges(clip).map(([a, b]) => [a, b]);

describe("the texts of a reel", () => {
  const text = (id: string, start: number, end: number): TextOverlay => ({
    ...{ id, start, end, text: id, x: 50, y: 30, size: 6 },
    ...{ style: "box", color: "accent" },
  });
  const written = (): Project => {
    const project = talk();
    const [late, early, middle] = project.clips;
    return {
      ...project,
      clips: [
        { ...late, texts: [text("goodbye", 3026, 3030)] },
        {
          ...early,
          texts: [text("note", 65, 70), text("badge", 60, 90)],
        },
        { ...middle, texts: [text("fact", 1250, 1254)] },
      ],
    };
  };
  const names = (reel: Clip) => reel.texts?.map(({ id }) => id);

  it("are those of its moments, but nothing that says goodbye", () => {
    const reel = make(written());
    expect(names(reel)).toEqual(["note", "fact"]);
    expect(reel.texts![0]).toEqual(text("note", 65, 70));
    expect(names(make(talk()))).toBeUndefined();
  });
  it("say the same in every language, but titles stay with their clips", () => {
    const project = written();
    const [late, early, middle] = project.clips;
    const translated = (texts: Record<string, string>) => ({
      Spanish: { headline: "Título", texts },
    });
    const reel = make({
      ...project,
      clips: [
        { ...late, translated: translated({ goodbye: "Adiós" }) },
        {
          ...early,
          translated: translated({ note: "Nota", badge: "Insignia" }),
        },
        { ...middle, translated: translated({ fact: "Dato" }) },
      ],
    });
    expect(names(reel)).toEqual(["note", "fact"]);
    expect(reel.translated).toEqual({
      Spanish: { texts: { note: "Nota", fact: "Dato" } },
    });
    expect(make(project)).not.toHaveProperty("translated");
  });
  it("are left out with what they were written on", () => {
    const project = written();
    const strongest = make(project, 30);
    const shown = pairs(strongest);
    for (const { start, end } of strongest.texts ?? [])
      expect(shown.some(([from, to]) => end > from && start < to)).toBe(true);
    // None of the strongest lines of this one is at the end of the clip.
    const late = shown.some(([from, to]) => to > 1250 && from < 1254);
    expect(!!names(strongest)?.includes("fact")).toBe(late);
  });
});

describe("the sounds of a reel", () => {
  const sound = (time: number): ClipSound => ({
    ...{ id: `sound ${time}`, time, sound: "ding" },
  });
  const sounding = (): Project => {
    const project = talk();
    const [late, early, middle] = project.clips;
    return {
      ...project,
      clips: [
        late,
        // One of them was trimmed away, and is not heard in the clip either.
        { ...early, sounds: [sound(1), sound(66)] },
        { ...middle, sounds: [sound(1252)] },
        { ...early, id: "copy", sounds: [sound(66)] },
      ],
    };
  };
  it("are those of its moments, each of them once", () => {
    const { sounds } = make(sounding());
    expect(sounds).toEqual([sound(66), sound(1252)]);
    expect(make(talk()).sounds).toBeUndefined();
  });
  it("are left out with the lines that they were for", () => {
    const strongest = make(sounding(), 30);
    const shown = pairs(strongest);
    const isShown = (time: number) =>
      shown.some(([from, to]) => time >= from && time < to);
    expect((strongest.sounds ?? []).map(({ time }) => time)).toEqual(
      [66, 1252].filter(isShown),
    );
  });
});

describe("a reel of whole clips", () => {
  it("shows every clip once, in the order of the video", () => {
    const project = talk();
    const reel = make(project);
    expect(pairs(reel)).toEqual([
      [60, 90],
      [1200, 1260],
      [3000, 3030],
    ]);
    expect(outputDuration(reel)).toBe(120);
    expect(reel).toMatchObject({
      title: "Highlights",
      reason: "3 clips in one video.",
      appearance: { transition: "fade" },
    });
    expect(isReel(reel)).toBe(true);
    expect(isReel(project.clips[0])).toBe(false);
    // Somebody only took a few sentences out of this one.
    const shortened: Clip = {
      ...project.clips[2],
      cuts: [{ start: 1210, end: 1220, kind: "manual" }],
    };
    expect(momentsOf(shortened)).toHaveLength(2);
    expect(isReel(shortened)).toBe(false);
    const next = { ...project, clips: [...project.clips, reel] };
    expect(projectSchema.safeParse(next).success).toBe(true);
    expect(make(next, undefined, project.clips).title).toBe("Highlights 2");
  });

  it("plays what several clips share only once", () => {
    const project = talk();
    project.clips = [
      { id: "a", title: "A", start: 10, end: 40 },
      { id: "b", title: "B", start: 30, end: 60 },
      { id: "c", title: "C", start: 60, end: 80 },
    ];
    const reel = make(project);
    expect(pairs(reel)).toEqual([[10, 80]]);
    expect(reel.cuts).toEqual([]);
    expect(reelSeconds(planReel(project, project.clips))).toBe(70);
  });

  it("leaves out what the clips leave out, and remembers why", () => {
    const project = talk();
    project.clips[1].cuts = [{ start: 70, end: 71, kind: "pause" }];
    const reel = make(project);
    expect(reel.cuts).toEqual([
      { start: 70, end: 71, kind: "pause" },
      { start: 90, end: 1200, kind: "manual" },
      { start: 1260, end: 3000, kind: "manual" },
    ]);
    // A shortened pause is no other moment.
    expect(momentsOf(reel)).toHaveLength(3);
  });

  it("does not repeat the project's own transition", () => {
    const project = { ...talk(), transition: "fade" as const };
    expect(make(project).appearance).toBeUndefined();
    expect(madeWith(project, {})).toEqual({ transition: "none" });
  });

  it("can have a sound between its moments", () => {
    const project = talk();
    expect(madeWith(project, {})).toBeUndefined();
    expect(madeWith(project, { sound: true })).toEqual({ soundFor: ["jumps"] });
    // What else has a sound keeps it.
    const sounding: Project = { ...project, soundFor: ["jumps", "texts"] };
    expect(madeWith(sounding, { sound: true })).toBeUndefined();
    expect(madeWith(sounding, {})).toEqual({ soundFor: ["texts"] });
    let alike = project;
    for (const { id } of project.clips)
      alike = applyAppearance(alike, { soundFor: ["emoji"] }, id);
    expect(madeWith(alike, {})).toEqual({ soundFor: ["emoji"] });
    expect(madeWith(alike, { sound: true })).toEqual({
      soundFor: ["jumps", "emoji"],
    });
  });
});

describe("a reel of strong lines", () => {
  it("stays within its length and inside of the clips", () => {
    const project = talk();
    for (const seconds of [30, 60, 90]) {
      const parts = planReel(project, project.clips, seconds);
      const reel = make(project, seconds);
      expect(outputDuration(reel)).toBeLessThanOrEqual(seconds);
      expect(outputDuration(reel)).toBeGreaterThan(seconds * 0.6);
      expect(parts.map(({ clip }) => clip.id)).toEqual([
        "early",
        "middle",
        "late",
      ]);
      for (const { clip, ranges, line } of parts) {
        expect(line).toBeTruthy();
        for (const { start, end } of ranges) {
          expect(start).toBeGreaterThanOrEqual(clip.start);
          expect(end).toBeLessThanOrEqual(clip.end);
        }
      }
      expect(reel.reason).toBe("The strongest lines of 3 clips.");
    }
  });

  it("uses its time even where sentences do not divide it evenly", () => {
    const project = talk();
    // Two of these take a little more than a third of half a minute.
    project.cues = project.cues.map((cue, index) => ({
      ...cue,
      start: index * 5 + 0.2,
      end: index * 5 + 4.8,
    }));
    const seconds = reelSeconds(planReel(project, project.clips, 30));
    expect(seconds).toBeGreaterThan(24);
    expect(seconds).toBeLessThanOrEqual(30);
  });

  it("prefers the best clips when there is no time for all", () => {
    const project = talk();
    project.clips = Array.from({ length: 12 }, (_, index) => ({
      id: `c${index}`,
      title: `Clip ${index + 1}`,
      start: index * 60,
      end: index * 60 + 30,
      score: index === 7 ? undefined : 40 + index * 3,
    }));
    const parts = planReel(project, project.clips, 30);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.length).toBeLessThanOrEqual(6);
    for (const { clip } of parts) expect(clip.score).toBeGreaterThan(50);
  });

  it("takes the opening of a clip in which nothing short is said", () => {
    const project = talk();
    project.cues = [
      { id: "long", start: 60, end: 89, text: "word ".repeat(80).trim() },
    ];
    const [part] = planReel(project, [project.clips[1]], 30);
    expect(part.ranges).toEqual([{ start: 60, end: 85 }]);
    expect(part.line).toBeUndefined();
  });

  it("does not find a line that begins in one video and ends in the next", () => {
    const project = talk();
    const plan = (parts?: Project["parts"]) =>
      planReel({ ...project, parts }, project.clips, 45).map(
        ({ ranges: [range], line }) => ({ ...range, line }),
      );
    const joints = plan().map(({ start, end }) => (start + end) / 2);
    const parts = [0, ...joints].map((start) => ({ name: "a.mp4", start }));
    const found = plan(parts);
    for (const [index, { start, end, line }] of found.entries()) {
      expect(end < joints[index] || start >= joints[index]).toBe(true);
      expect(line).toBeTruthy();
    }
  });

  it("skips what is cut from the clip already", () => {
    const project = talk();
    const clip: Clip = {
      ...project.clips[1],
      cuts: [{ start: 60, end: 80, kind: "manual" }],
    };
    const [part] = planReel(project, [clip], 30);
    expect(part.ranges[0].start).toBeGreaterThanOrEqual(80);
  });
});

describe("the look of a reel", () => {
  it("keeps what all clips have in common, and nothing else", () => {
    let project = talk();
    for (const { id } of project.clips)
      project = applyAppearance(
        project,
        { captionStyle: "impact", look: id === "late" ? "mono" : "vivid" },
        id,
      );
    const styled = projectForClip(project, make(project));
    expect(styled.captionStyle).toBe("impact");
    expect(styled.look).toBe(project.look);
  });

  it("changes between moments the way that was asked for", () => {
    let project = talk();
    for (const { id } of project.clips)
      project = applyAppearance(project, { transition: "slide" }, id);
    expect(madeWith(project, { transition: "zoom" })).toEqual({
      transition: "zoom",
    });
    expect(madeWith(project, { transition: "none" })).toBeUndefined();
  });

  it("frames every moment like its clip", () => {
    let project = { ...talk(), cropX: 50 };
    project = applyAppearance(project, { cropX: 20 }, "early");
    project = applyAppearance(
      project,
      {
        cropKeyframes: [
          { time: 1200, x: 0, y: 50 },
          { time: 1260, x: 100, y: 50 },
        ],
      },
      "middle",
    );
    const reel = make(project);
    const styled = projectForClip(project, reel);
    expect(cropKeyframesError(styled.cropKeyframes, 3600)).toBeUndefined();
    const at = (time: number) => Math.round(cropFocusAtTime(styled, time).x);
    expect([60, 75, 90].map(at)).toEqual([20, 20, 20]);
    expect([1200, 1230, 1260].map(at)).toEqual([0, 50, 100]);
    expect([3000, 3030].map(at)).toEqual([50, 50]);
    // Jumps with a camera cut stay exact to the picture.
    const cut = [
      { time: 1229.9996, x: 0, y: 50 },
      { time: 1229.9998, x: 90, y: 50 },
    ];
    project = applyAppearance(project, { cropKeyframes: cut }, "middle");
    expect(make(project).appearance?.cropKeyframes).toEqual(
      expect.arrayContaining(cut),
    );
    // Without differences, the project's own framing does.
    expect(make(talk()).appearance?.cropKeyframes).toBeUndefined();
  });

  describe("with closer looks", () => {
    const styled = (own: Record<string, Partial<Project>>, all = {}) =>
      Object.entries(own).reduce(
        (project, [id, changes]) => applyAppearance(project, changes, id),
        { ...talk(), cropX: 40, ...all },
      );
    /** What is seen, how much of it, and where in the frame. */
    const look = (project: Project, clip: Clip, time: number) => {
      const settings = projectForClip(project, clip);
      const [view, ...others] = viewsAt(settings, time, frameSize(settings));
      expect(others).toEqual([]);
      const { place, focus, zoom, pictures } = view;
      const { sx, sw } = cropRect(pictures, settings, place, focus, zoom);
      return { place, sx: Math.round(sx), scale: place.width / sw };
    };
    const clipOf = (project: Project, id: string) =>
      project.clips.find((clip) => clip.id === id)!;
    const TIMES = {
      early: [60, 69, 70, 80, 90],
      middle: [1200, 1230],
      late: [3000, 3010, 3011, 3030],
    };

    it("is as close as every clip, and no longer than that", () => {
      const points = [
        { time: 70, x: 10, y: 20 },
        { time: 85, x: 60, y: 40 },
      ];
      const closer: Scene = { time: 70, only: 0, zoom: 240, points };
      // One of them shows all of the video from before it begins.
      const wide: Scene = { time: 5, only: 0, zoom: 10 };
      const project = styled({
        early: { cropX: 20, cropScenes: [closer] },
        late: { cropScenes: [wide, { time: 3011 }] },
      });
      const reel = make(project);
      expect(reel.appearance?.cropScenes).toEqual([
        closer,
        { time: 1200 },
        { ...wide, time: 3000 },
        { time: 3011 },
      ]);
      expect(projectSchema.safeParse(project).success).toBe(true);
      for (const [id, times] of Object.entries(TIMES))
        for (const time of times)
          expect(look(project, reel, time), `${time}`).toEqual(
            look(project, clipOf(project, id), time),
          );
    });

    it("says nothing about them if they are all that clips differ in", () => {
      const cropScenes: Scene[] = [{ time: 65, only: 0, zoom: 150 }];
      const project = styled({ early: { cropScenes } });
      expect(make(project).appearance).toEqual({
        transition: "fade",
        // It looks as usual as soon as another clip begins.
        cropScenes: [...cropScenes, { time: 1200 }],
      });
      // What happens at other times is not in the reel.
      const elsewhere = [{ time: 5, only: 0 as const, zoom: 150 }, { time: 9 }];
      const before = styled({ early: { cropScenes: elsewhere } });
      expect(make(before).appearance).toEqual({ transition: "fade" });
    });

    it("is as many times closer in the layout that it has", () => {
      const cropScenes: Scene[] = [{ time: 70, only: 0, zoom: 64 }];
      const project = styled({ early: { frameMode: "fit", cropScenes } });
      const early = clipOf(project, "early");
      const closeness = (clip: Clip) =>
        look(project, clip, 80).scale / look(project, clip, 65).scale;
      expect(closeness(early)).toBeCloseTo(2, 0);
      const reel = make(project);
      expect(projectForClip(project, reel).frameMode).toBeUndefined();
      expect(closeness(reel)).toBeCloseTo(closeness(early), 1);
      // All of them agree here, so that the reel looks the same.
      const own = { frameMode: "card", cardShape: "4:5", cropScenes } as const;
      const card = styled({ early: own, middle: own, late: own });
      const looks = (clip: Clip) => [61, 75].map((at) => look(card, clip, at));
      expect(looks(make(card))).toEqual(looks(clipOf(card, "early")));
    });

    it("keeps them in one view of a split screen, but not the other way", () => {
      const split = { frameMode: "split" } as const;
      const cropScenes: Scene[] = [{ time: 70, only: 0, zoom: 200 }];
      const splitScenes: Scene[] = [{ time: 1210, only: 1 }];
      const project = styled({
        early: { cropX: 70, cropScenes, splitScenes },
        middle: { ...split, splitScenes, cropScenes },
      });
      const reel = make(project);
      expect(reel.appearance?.cropScenes).toBeUndefined();
      expect(reel.appearance?.splitScenes).toEqual([
        cropScenes[0],
        { time: 1200 },
        splitScenes[0],
        { time: 3000 },
      ]);
      for (const time of [65, 75])
        expect(look(project, reel, time)).toEqual(
          look(project, clipOf(project, "early"), time),
        );
      // The layout of the others cannot be divided, so nothing is.
      const fitted = styled({
        early: { frameMode: "fit", cropScenes },
        middle: { ...split, splitScenes, cropScenes },
      });
      const { appearance } = make(fitted);
      expect(appearance?.splitScenes).toBeUndefined();
      expect(appearance?.cropScenes?.map(({ time }) => time)).toEqual([
        70, 1200,
      ]);
    });
  });

  describe("with a split screen", () => {
    const split = { frameMode: "split" } as const;
    /** What each view shows at some time: which part, and how close. */
    const views = (project: Project, clip: Clip, time: number) =>
      splitPlaces(projectForClip(project, clip), time, 720, 1280).map(
        ({ place, focus, zoom }) => ({
          height: place.height,
          x: Math.round(focus.x),
          zoom: Math.round(zoom * 100),
        }),
      );
    const styled = (own: Record<string, Partial<Project>>) =>
      Object.entries(own).reduce(
        (project, [id, changes]) => applyAppearance(project, changes, id),
        { ...talk(), cropX: 40 },
      );

    it("gives all of the frame to clips that had it", () => {
      const project = styled({
        early: { cropX: 70, cropZoom: 150 },
        middle: {
          ...split,
          splitKeyframes: [
            {
              time: 1200,
              parts: [
                { x: 10, y: 50, zoom: 200 },
                { x: 90, y: 50, zoom: 180 },
              ],
            },
            { time: 1230, parts: [{ x: 60, y: 50 }] },
          ],
        },
      });
      const reel = make(project);
      expect(reel.appearance?.frameMode).toBe("split");
      const track = reel.appearance?.splitKeyframes;
      expect(splitKeyframesError(track, 3600)).toBeUndefined();
      expect(projectSchema.safeParse(project).success).toBe(true);
      const at = (time: number) => views(project, reel, time);
      const whole = { height: 1280, zoom: 100 };
      expect(at(75)).toEqual([{ ...whole, x: 70, zoom: 150 }]);
      expect(at(1210)).toEqual([
        { height: 640, x: 10, zoom: 200 },
        { height: 640, x: 90, zoom: 180 },
      ]);
      expect(at(1245)).toEqual([{ ...whole, x: 60 }]);
      expect(at(3010)).toEqual([{ ...whole, x: 40 }]);
    });

    it("stays aimed by hand where all clips are, in the same way", () => {
      const aimed = { ...split, splitX: 30, splitZoom: 150, splitX2: 70 };
      const project = styled({ early: aimed, middle: aimed, late: aimed });
      const reel = make(project);
      expect(reel.appearance).toEqual({ ...aimed, transition: "fade" });
      // Or like the project, if that is what they have in common.
      expect(make({ ...talk(), ...split }).appearance).toEqual({
        transition: "fade",
      });
    });

    it("shows both halves of every clip, as close as they were", () => {
      const project = styled({
        early: { ...split, splitX: 10 },
        middle: { ...split, cropZoom: 120, splitZoom2: 200 },
        late: { ...split, splitX2: 60 },
      });
      const reel = make(project);
      for (const [id, time] of [
        ["early", 70],
        ["middle", 1220],
        ["late", 3015],
      ] as const) {
        const clip = project.clips.find((clip) => clip.id === id)!;
        expect(views(project, reel, time)).toEqual(views(project, clip, time));
      }
    });

    it("divides the frame like its first split screen", () => {
      const WIDE = 1.7778;
      const project = styled({
        early: { cropX: 70 },
        middle: { ...split, splitShape: WIDE, splitX: 20, splitX2: 70 },
        late: { ...split, splitX: 30, splitX2: 60, splitZoom2: 200 },
      });
      const reel = make(project);
      expect(reel.appearance).toMatchObject({ splitShape: WIDE });
      const shown = (clip: Clip, time: number) =>
        splitPlaces(projectForClip(project, clip), time, 720, 1280).map(
          ({ place, focus, zoom }) => {
            const { sx, sw } = frameRect(
              ...([1920, 1080, place.width, place.height] as const),
              ...(["fill", focus.x, focus.y, zoom] as const),
            );
            return { height: place.height, middle: sx + sw / 2, sw };
          },
        );
      const middle = project.clips.find(({ id }) => id === "middle")!;
      expect(shown(reel, 1220)).toEqual(shown(middle, 1220));
      // The other one had two halves. What was in their middle still is.
      const late = project.clips.find(({ id }) => id === "late")!;
      const [was, is] = [shown(late, 3015), shown(reel, 3015)];
      expect(is.map(({ height }) => height)).toEqual([405, 875]);
      expect(is[1].middle).toBeCloseTo(was[1].middle, -1);
    });

    it("switches between its views like each clip does", () => {
      const project = styled({
        early: {
          ...split,
          splitX: 10,
          splitScenes: [
            // Chosen before the clip begins.
            { time: 50, only: 1 },
            { time: 70 },
            {
              time: 80,
              only: 0,
              zoom: 250,
              points: [{ time: 80, x: 33, y: 50 }],
            },
          ],
        },
        // These two show everything that a split screen shows.
        middle: { ...split, splitX2: 80 },
        late: { cropX: 60, splitScenes: [{ time: 3005, only: 1 }] },
      });
      const reel = make(project);
      expect(reel.appearance?.splitScenes?.map(({ time }) => time)).toEqual([
        60, 70, 80, 1200,
      ]);
      expect(projectSchema.safeParse(project).success).toBe(true);
      const clipOf = (id: string) =>
        project.clips.find((one) => one.id === id)!;
      for (const time of [60, 65, 70, 75, 80, 89])
        expect(views(project, reel, time)).toEqual(
          views(project, clipOf("early"), time),
        );
      expect(views(project, reel, 65)).toHaveLength(1);
      expect(views(project, reel, 85)).toMatchObject([{ x: 33, zoom: 250 }]);
      expect(views(project, reel, 1230)).toHaveLength(2);
      expect(views(project, reel, 3010)).toEqual([
        { height: 1280, x: 60, zoom: 100 },
      ]);
    });

    it("looks closer at one of both views only as long as its clip", () => {
      const closer = { time: 70, closer: 1 as const, zoom: 220 };
      const project = styled({
        early: { ...split, splitX: 10, splitScenes: [closer] },
        middle: { ...split, splitX: 20 },
        late: { ...split, splitX: 30, splitScenes: [{ ...closer, time: 5 }] },
      });
      const reel = make(project);
      expect(reel.appearance?.splitScenes).toEqual([
        closer,
        { time: 1200 },
        { ...closer, time: 3000 },
      ]);
      for (const [id, times] of [
        ["early", [65, 75]],
        ["middle", [1201, 1230]],
        ["late", [3001, 3020]],
      ] as const) {
        const clip = project.clips.find((clip) => clip.id === id)!;
        for (const time of times)
          expect(views(project, reel, time)).toEqual(
            views(project, clip, time),
          );
      }
    });

    it("needs nothing else if that is all that clips differ in", () => {
      const lone = [{ time: 65, only: 1 as const }];
      const project = applyAppearance(
        { ...talk(), ...split, splitX: 20 },
        { splitScenes: lone },
        "early",
      );
      expect(make(project).appearance).toEqual({
        transition: "fade",
        // Both are back as soon as another clip begins.
        splitScenes: [...lone, { time: 1200 }],
      });
      // In a clip with one view of the whole frame, it says nothing.
      const whole = applyAppearance(talk(), { splitScenes: lone }, "early");
      expect(make(whole).appearance).toEqual({ transition: "fade" });
      // Neither does what happens at other times, even if all clips have it.
      const elsewhere = [{ time: 5, only: 1 as const }, { time: 9 }];
      const own = { ...split, splitScenes: elsewhere };
      const same = styled({ early: own, middle: own, late: own });
      expect(make(same).appearance).toEqual({ ...split, transition: "fade" });
    });

    it("shows both views all the time if they are switched too often", () => {
      const often = Array.from({ length: 500 }, (_, index) => ({
        time: 60 + index * 0.05,
        ...(index % 2 ? {} : { only: 1 as const }),
      }));
      const project = styled({
        early: { ...split, splitScenes: often },
        middle: { ...split, splitScenes: [{ time: 1210, only: 0 }] },
        late: split,
      });
      const { appearance } = make(project);
      expect(appearance?.splitScenes).toBeUndefined();
    });

    it("has its small view where all clips have it", () => {
      const corner = {
        ...split,
        splitShape: "frame",
        splitCorner: "top-left",
        splitCornerShape: "circle",
      } as const;
      const project = styled({ early: corner, middle: corner, late: corner });
      expect(make(project).appearance).toEqual({
        ...corner,
        transition: "fade",
      });
      const mixed = styled({ early: corner, middle: { ...split, splitX: 5 } });
      expect(make(mixed).appearance).toMatchObject({
        ...corner,
        splitShape2: 0,
      });
    });

    it("cannot divide what others show as a whole", () => {
      const project = styled({
        early: { frameMode: "fit" },
        middle: { ...split, splitScenes: [{ time: 1210, only: 1 }] },
      });
      const { appearance } = make(project);
      expect(appearance?.splitKeyframes).toBeUndefined();
      expect(appearance?.splitScenes).toBeUndefined();
      expect(appearance?.frameMode).toBeUndefined();
    });
  });
});

describe("the speed of a reel", () => {
  const at = (...speeds: (number | undefined)[]) => {
    const project = talk();
    const clips = project.clips.map((clip, index) => ({
      ...clip,
      speed: speeds[index],
    }));
    return { ...project, clips };
  };
  it("is the one that all of its clips have", () => {
    const reel = make(at(1.25, 1.25, 1.25));
    expect(reel.speed).toBe(1.25);
    expect(outputDuration(reel)).toBe(96);
    expect("speed" in make(at(1.25, undefined, 1.25))).toBe(false);
    expect("speed" in make(at())).toBe(false);
  });
  it("leaves room for more in the same time", () => {
    const [usual, fast] = [at(), at(1.5, 1.5, 1.5)].map((project) => {
      const parts = planReel(project, project.clips, 30);
      expect(reelSeconds(parts)).toBeLessThanOrEqual(30);
      expect(reelSeconds(parts)).toBeCloseTo(outputDuration(make(project, 30)));
      return parts.reduce((sum, { seconds }) => sum + seconds, 0);
    });
    expect(fast).toBeGreaterThan(usual * 1.2);
    expect(fast).toBeLessThanOrEqual(45);
  });
  it("does not decide whether something is a reel", () => {
    const [clip] = at().clips;
    const cuts = [{ start: 3005, end: 3015, kind: "manual" as const }];
    // It shows 20 of 30 seconds, so it is an ordinary clip at any speed.
    expect(isReel({ ...clip, cuts })).toBe(false);
    expect(isReel({ ...clip, cuts, speed: 2 })).toBe(false);
  });
});
