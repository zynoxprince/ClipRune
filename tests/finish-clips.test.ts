import { describe, expect, it } from "vitest";
import { projectForClip } from "@/lib/appearance";
import { outputDuration } from "@/lib/cuts";
import {
  describeFinish,
  finishClips,
  NO_FINISH,
  POLISH,
} from "@/lib/finish-clips";
import { projectSchema } from "@/lib/project-schema";
import { createProject, type Clip, type Project } from "@/lib/types";

const spoken = (text: string, start: number) => ({
  text,
  start,
  end: start + 0.4,
});
function podcast(): Project {
  return {
    ...createProject("Podcast", 60, "podcast.mp4", 1920, 1080),
    cues: [
      { id: "a", start: 0, end: 4, text: "The biggest mistake was free." },
      { id: "b", start: 30, end: 34, text: "Never work for money alone." },
    ],
    words: [
      spoken("The", 0),
      spoken("um", 0.6),
      spoken("biggest", 1.2),
      spoken("mistake", 3.5),
      spoken("Never", 30),
      spoken("work", 30.5),
    ],
    clips: [
      { id: "old", title: "Made by hand", start: 0, end: 10 },
      { id: "new", title: "The biggest mistake", start: 0, end: 5 },
    ],
  };
}
const everything = {
  template: "bold",
  keywords: true,
  tighten: true,
  title: true,
  post: true,
  loudness: true,
  noise: true,
};

describe("finishing clips", () => {
  it("changes nothing when nothing is asked for", () => {
    const project = podcast();
    expect(finishClips(project, ["new"], NO_FINISH)).toEqual(project);
  });

  it("gives new clips a look, a title and shorter pauses", () => {
    const project = finishClips(podcast(), ["new"], everything);
    const [old, fresh] = project.clips;
    expect(old).toEqual(podcast().clips[0]);
    expect(projectForClip(project, old).captionStyle).toBe("pop");
    expect(projectForClip(project, fresh)).toMatchObject({
      captionStyle: "impact",
      motion: "punch",
      captionKeywords: true,
      evenLoudness: true,
    });
    expect(fresh.headline).toBe("The biggest mistake");
    expect(fresh.post?.title).toBe("The biggest mistake");
    expect(fresh.tighten).toMatchObject({ fillers: true, pauses: true });
    expect(outputDuration(fresh)).toBeLessThan(4);
    expect(projectSchema.safeParse(project).success).toBe(true);
  });

  it("cuts pauses only where somebody knows about them", () => {
    const parts = [
      { name: "podcast.mp4", start: 0 },
      { name: "added later.mp4", start: 20 },
    ];
    const clips = [
      { id: "old", title: "Both videos", start: 0, end: 30.5 },
      { id: "new", title: "Only the new one", start: 20, end: 29 },
    ];
    const words = podcast().words!.slice(0, 4);
    const before = { ...podcast(), parts, clips, words };
    const ids = ["old", "new"];
    const after = finishClips(before, ids, everything);
    // Nothing was heard in the new one yet, which is no silence.
    expect(after.clips.map((clip) => clip.cuts)).toEqual([
      undefined,
      undefined,
    ]);
    expect(describeFinish(before, after, ids)).not.toContain("silence");

    const waveform = {
      peaks: [1],
      duration: 60,
      quiet: [[22, 25]] as [number, number][],
    };
    const heard = { ...before, waveform };
    const finished = finishClips(heard, ids, everything);
    const [both, fresh] = finished.clips;
    expect(both.tighten).toMatchObject({ fillers: true, pauses: true });
    expect(both.cuts!.filter(({ end }) => end < 20).length).toBeGreaterThan(0);
    const pause = { kind: "pause", start: 22.1, end: 24.9 };
    expect(both.cuts!.filter(({ end }) => end >= 20)).toEqual([pause]);
    expect(fresh.tighten).toMatchObject({ fillers: false, pauses: true });
    expect(fresh.cuts).toEqual([pause]);
    expect(describeFinish(heard, finished, ["new"])).toContain("s of silence");
    expect(describeFinish(heard, finished, ids)).toContain(
      "s of fillers and silence",
    );
    // Nobody counts tenths of a second there.
    const cuts = [{ ...pause, end: 34.5 }] as Clip["cuts"];
    const longer = heard.clips.map((clip) =>
      clip.id === "new" ? { ...clip, end: 40, cuts } : clip,
    );
    expect(describeFinish(heard, { ...heard, clips: longer }, ["new"])).toBe(
      "cut 12 s of silence",
    );
  });

  it("styles the whole project when every clip is new", () => {
    const project = finishClips(podcast(), ["old", "new"], everything);
    expect(project.captionStyle).toBe("impact");
    expect(project.clips.every((clip) => !clip.appearance)).toBe(true);
  });

  it("highlights words only in captions of the chosen clips", () => {
    const project = finishClips(podcast(), ["new"], {
      ...NO_FINISH,
      keywords: true,
    });
    expect(project.cues[0].keywords?.length).toBeGreaterThan(0);
    expect(project.cues[1].keywords).toBeUndefined();
  });

  it("keeps titles and words that somebody chose", () => {
    const project = podcast();
    project.clips[1].headline = "My own title";
    project.cues[0].keywords = ["was"];
    const finished = finishClips(project, ["new"], everything);
    expect(finished.clips[1].headline).toBe("My own title");
    expect(finished.cues[0].keywords).toEqual(["was"]);
  });

  it("drafts posts without the words it cut, and keeps written ones", () => {
    const project = podcast();
    project.cues[0].text = "The um biggest mistake was free.";
    project.clips[1].title = "Clip 2";
    const own = { title: "Mine", caption: "", hashtags: [] };
    project.clips[0].post = own;
    const { clips } = finishClips(project, ["old", "new"], everything);
    expect(clips[0].post).toBe(own);
    expect(clips[1].post?.title).toBe("The biggest mistake was free");
    expect(projectSchema.safeParse({ ...project, clips }).success).toBe(true);
  });

  describe("in another language", () => {
    const spanish = (changes: Partial<Project> = {}): Project => ({
      ...podcast(),
      captionLanguage: "Spanish",
      cues: podcast().cues.map((cue) => ({
        ...cue,
        translated: { Spanish: "El mayor error fue regalarlo todo." },
      })),
      ...changes,
    });
    const finish = (project: Project) => {
      const next = finishClips(project, ["new"], {
        ...{ ...NO_FINISH, title: true, post: true },
      });
      return {
        clip: next.clips[1],
        done: describeFinish(project, next, ["new"]),
      };
    };

    it("drafts a post in the language that people see", () => {
      const { clip, done } = finish(spanish());
      expect(clip.post).toBeUndefined();
      expect(clip.translated?.Spanish?.post?.title).toBe(
        "El mayor error fue regalarlo todo",
      );
      // A title on the picture is written once, and translated from there.
      expect(clip.headline).toBe("The biggest mistake");
      expect(clip.translated?.Spanish?.headline).toBeUndefined();
      expect(done).toBe("put a title on the picture and drafted a post");
    });

    it("names a clip in the language that is spoken in it", () => {
      const project = spanish();
      project.clips[1].title = "Clip 2";
      expect(finish(project).clip.title).toBe("The biggest mistake was free");
    });

    it("keeps a post that somebody has written in it", () => {
      const project = spanish();
      const written = { Spanish: { post: { caption: "Mío" } } };
      project.clips[1].translated = written;
      const { clip, done } = finish(project);
      expect(clip.translated).toEqual(written);
      expect(clip.post).toBeUndefined();
      expect(done).toBe("put a title on the picture");
    });

    it("drafts one in the original if captions have no other", () => {
      const { clip } = finish(spanish({ cues: podcast().cues }));
      expect(clip.post?.title).toBe("The biggest mistake");
      expect(clip.translated).toBeUndefined();
    });
  });

  it("cannot tighten without word timing", () => {
    const project = { ...podcast(), words: undefined };
    const [, fresh] = finishClips(project, ["new"], everything).clips;
    expect(fresh.tighten).toBeUndefined();
    expect(fresh.cuts).toBeUndefined();
  });

  it("keeps on-screen titles short enough to read", () => {
    const project = podcast();
    project.clips[1].title =
      "The biggest mistake I ever made in my whole life was charging nine dollars a month";
    const [, fresh] = finishClips(project, ["new"], {
      ...NO_FINISH,
      title: true,
    }).clips;
    expect(fresh.headline!.length).toBeLessThanOrEqual(60);
    expect(fresh.title).toHaveLength(82);
  });
});

describe("polishing clips", () => {
  const polish = (project: Project, ids: string[]) => {
    const next = finishClips(project, ids, POLISH);
    return { next, done: describeFinish(project, next, ids) };
  };

  it("does all of it at once, and says what", () => {
    const project = podcast();
    project.clips[1].title = "Clip 2";
    const { next, done } = polish(project, ["new"]);
    expect(done).toBe(
      "cut 3.3 s of fillers and silence, highlighted key words, evened out the loudness, put a title on the picture and drafted a post",
    );
    const [old, fresh] = next.clips;
    expect(old).toEqual(project.clips[0]);
    expect(fresh).toMatchObject({
      title: "The biggest mistake was free",
      headline: "The biggest mistake was free",
      post: { title: "The biggest mistake was free" },
      appearance: { captionKeywords: true, evenLoudness: true },
    });
    // The look is somebody's own choice.
    expect(projectForClip(next, fresh).captionStyle).toBe("pop");
    expect(projectSchema.safeParse(next).success).toBe(true);
  });

  it("has nothing to do a second time", () => {
    for (const ids of [["new"], ["old", "new"]]) {
      const { next } = polish(podcast(), ids);
      const again = polish(next, ids);
      expect(again.done).toBe("");
      expect(again.next).toEqual(next);
    }
  });

  it("names only what was missing", () => {
    const { next } = polish(podcast(), ["new"]);
    next.clips[1] = { ...next.clips[1], post: undefined, headline: undefined };
    expect(polish(next, ["new"]).done).toBe(
      "put a title on the picture and drafted a post",
    );
    next.clips[1] = { ...next.clips[1], headline: "Mine" };
    expect(polish(next, ["new"]).done).toBe("drafted a post");
  });

  it("does not mark a clip as special for settings it has anyway", () => {
    const project = podcast();
    project.captionKeywords = project.evenLoudness = true;
    const { next } = polish(project, ["new"]);
    expect(next.clips[1].appearance).toBeUndefined();
    project.evenLoudness = undefined;
    expect(polish(project, ["new"]).next.clips[1].appearance).toEqual({
      evenLoudness: true,
    });
  });

  it("leaves stricter or gentler pauses the way they were set", () => {
    const project = podcast();
    project.clips[1].tighten = { fillers: true, pauses: true, maxPause: 2.6 };
    const { next } = polish(project, ["new"]);
    expect(next.clips[1].tighten?.maxPause).toBe(2.6);
    // The pause before "mistake" is shorter than that.
    expect(next.clips[1].cuts?.some(({ kind }) => kind === "pause")).toBe(true);
    expect(outputDuration(next.clips[1])).toBeGreaterThan(3);
  });

  it("keeps a clip without a name when nothing is said in it", () => {
    const project = podcast();
    project.clips = [{ id: "quiet", title: "Clip 1", start: 40, end: 50 }];
    const { next } = polish(project, ["quiet"]);
    expect(next.clips[0].title).toBe("Clip 1");
    expect(next.clips[0].headline).toBeUndefined();
  });

  describe("with noise in the recording", () => {
    /** Voices at -20, and what the pauses of the first and last half hold. */
    const noisy = (first: number, last: number): Project => ({
      ...podcast(),
      waveform: {
        peaks: [1],
        duration: 300,
        quiet: [
          [4, 6],
          [204, 206],
        ],
        loudness: Array.from({ length: 1500 }, (_, index) => {
          const time = index / 5;
          const pause = time % 200 >= 4 && time % 200 < 6;
          return pause ? -(time < 150 ? first : last) : 20;
        }),
      },
      duration: 300,
      clips: [
        { id: "one", title: "Clip 1", start: 0, end: 10 },
        { id: "two", title: "Clip 2", start: 200, end: 210 },
      ],
    });
    const choices = ({ next }: { next: Project }) =>
      next.clips.map((clip) => projectForClip(next, clip).noise);

    it("turns down only what people would hear", () => {
      const both = polish(noisy(-45, -70), ["one", "two"]);
      expect(both.done).toContain("turned the noise down");
      expect(choices(both)).toEqual(["reduce", undefined]);
      const clean = polish(noisy(-61, -70), ["one", "two"]);
      expect(clean.done).not.toContain("noise");
      expect(choices(clean)).toEqual([undefined, undefined]);
      const everywhere = polish(noisy(-45, -50), ["one", "two"]);
      expect(everywhere.next.noise).toBe("reduce");
      expect(everywhere.next.clips[0].appearance).toBeUndefined();
    });

    it("leaves a decision alone that somebody made", () => {
      const project = noisy(-45, -45);
      project.clips[0].appearance = { noise: "keep" };
      project.clips[1].appearance = { noise: "remove" };
      const both = polish(project, ["one", "two"]);
      expect(choices(both)).toEqual(["keep", "remove"]);
      expect(both.done).not.toContain("noise");
    });

    it("stays out of clips that nobody chose", () => {
      expect(choices(polish(noisy(-45, -45), ["two"]))).toEqual([
        undefined,
        "reduce",
      ]);
    });
  });

  it("highlights nothing in between the moments of a reel", () => {
    const project = podcast();
    project.cues.push({
      id: "c",
      start: 50,
      end: 54,
      text: "Never regret the biggest mistake.",
    });
    project.words!.push(spoken("Never", 50.1), spoken("mistake.", 53.4));
    project.clips = [
      {
        id: "reel",
        title: "Highlights",
        start: 0,
        end: 54,
        cuts: [{ start: 4, end: 50, kind: "manual" }],
      },
    ];
    const { next } = polish(project, ["reel"]);
    expect(next.cues.map(({ keywords }) => !!keywords?.length)).toEqual([
      true,
      false,
      true,
    ]);
    expect(next.clips[0].title).not.toMatch(/highlights/i);
    expect(next.clips[0].cuts?.some(({ end }) => end >= 50)).toBe(true);
  });
});
