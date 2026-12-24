import { describe, expect, it } from "vitest";
import {
  asChapters,
  beginningNear,
  chapterAt,
  chapterRows,
  chapterStops,
  chaptersByCaption,
  chaptersIn,
  chaptersOf,
  chaptersOfSource,
  chaptersOfFile,
  chaptersProblem,
  clipOfEachChapter,
  hasChapterRows,
  moveChapter,
  movedChapters,
  nameOfChapter,
  readChapterRows,
  renameChapter,
  usableMarks,
  withChapter,
  withChapterRows,
  withoutChapter,
  type Mark,
} from "@/lib/chapters";
import { movesFor } from "@/lib/moves";
import { projectSchema } from "@/lib/project-schema";
import {
  createProject,
  type Chapter,
  type Clip,
  type Cut,
  type Project,
} from "@/lib/types";

const chapter = (time: number, title: string): Chapter => ({
  id: title,
  time,
  title,
});
const project = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 600, "talk.mp4", 1920, 1080),
  chapters: [
    chapter(0, "Hello"),
    chapter(60, "Pricing"),
    chapter(200, "Hiring"),
    chapter(500, "Goodbye"),
  ],
  ...changes,
});
const clip = (
  start: number,
  end: number,
  changes: Partial<Clip> = {},
): Clip => ({
  id: "clip",
  title: "A clip",
  start,
  end,
  ...changes,
});
const cut = (start: number, end: number): Cut => ({
  kind: "manual",
  start,
  end,
});
/** Only what matters: "0 Hello, 60 Pricing". */
const short = (chapters: readonly Mark[]) =>
  chapters.map(({ time, title }) => `${Number(time.toFixed(2))} ${title}`);

describe("the chapters of a project", () => {
  it("are in their order, whatever a file says", () => {
    const mixed = project({
      chapters: [chapter(60, "B"), chapter(0, "A"), chapter(90, "C")],
    });
    expect(short(chaptersOf(mixed))).toEqual(["0 A", "60 B", "90 C"]);
    expect(short(mixed.chapters!)).toEqual(["60 B", "0 A", "90 C"]);
  });

  it("stay the same list while nothing has to be sorted", () => {
    const sorted = project();
    expect(chaptersOf(sorted)).toBe(sorted.chapters);
    const none = project({ chapters: undefined });
    expect(chaptersOf(none)).toEqual([]);
    expect(chaptersOf(none)).toBe(chaptersOf(none));
  });

  it("tell which of them a moment belongs to", () => {
    const { chapters = [] } = project();
    const at = [0, 59.9, 60, 499, 600].map((time) => chapterAt(chapters, time));
    expect(at).toEqual([0, 0, 1, 2, 3]);
    expect(chapterAt([chapter(5, "Late")], 3)).toBe(-1);
  });

  it("have a name even where nobody has given them a title", () => {
    expect(nameOfChapter("  Two \n rows ", 0)).toBe("Two rows");
    expect(nameOfChapter("  ", 2)).toBe("Chapter 3");
  });
});

describe("the moment where a chapter begins", () => {
  const cues = [
    { id: "a", start: 1, end: 3, text: "One." },
    { id: "b", start: 3.1, end: 6, text: "Two." },
    { id: "c", start: 9, end: 12, text: "Three." },
  ];

  it("is right before the words that somebody has just heard", () => {
    expect(beginningNear(cues, 9)).toBe(8.75);
    expect(beginningNear(cues, 10.9)).toBe(8.75);
    // They come in a moment.
    expect(beginningNear(cues, 8.6)).toBe(8.75);
  });

  it("never has the last words of what was said before", () => {
    expect(beginningNear(cues, 3.5)).toBe(3);
    const overlapping = [cues[0], { ...cues[1], start: 2.5 }];
    expect(beginningNear(overlapping, 3)).toBe(2.5);
  });

  it("is where somebody has put it if nobody begins to talk there", () => {
    expect(beginningNear(cues, 11.5)).toBe(11.5);
    expect(beginningNear(cues, 7)).toBe(7);
    expect(beginningNear(cues, 0.2)).toBe(0.2);
    expect(beginningNear([], 7)).toBe(7);
  });

  it("is never before the video", () => {
    expect(beginningNear([{ ...cues[0], start: 0.1 }], 0.3)).toBe(0);
  });
});

describe("the caption with which a chapter begins", () => {
  const captions = [
    [0.5, 2],
    [2, 4],
    [6, 8],
    [8, 9],
  ].map(([start, end], index) => ({ id: `${index}`, start, end, text: "" }));
  const placesOf = (...times: number[]) =>
    [
      ...chaptersByCaption(
        times.map((time) => chapter(time, `${time}`)),
        captions,
      ),
    ].map(([place, found]) => [
      place,
      ...found.map(({ index, title }) => `${index}: ${title}`),
    ]);

  it("is the first one of which most is said after that", () => {
    expect(placesOf(0, 1.75, 5.8)).toEqual([
      [0, "0: 0"],
      [1, "1: 1.75"],
      [2, "2: 5.8"],
    ]);
    // Times of a caption are never exact, so a bit of it may be before.
    expect(placesOf(2.9)).toEqual([[1, "0: 2.9"]]);
    expect(placesOf(3.1)).toEqual([[2, "0: 3.1"]]);
  });

  it("can be the same for several, or none at all", () => {
    expect(placesOf(4.5, 5.5, 20)).toEqual([[2, "0: 4.5", "1: 5.5"]]);
    expect(placesOf()).toEqual([]);
    expect(chaptersByCaption([chapter(0, "A")], []).size).toBe(0);
  });
});

describe("changing chapters", () => {
  it("adds one between the others", () => {
    const { chapters, added } = withChapter(project(), {
      time: 100,
      title: "Discounts",
    });
    expect(short(chapters)).toEqual([
      "0 Hello",
      "60 Pricing",
      "100 Discounts",
      "200 Hiring",
      "500 Goodbye",
    ]);
    expect(chapters[2]).toBe(added);
  });

  it("begins with the video, whatever is added first", () => {
    const none = project({ chapters: undefined });
    const later = withChapter(none, { time: 40, title: "Pricing" });
    expect(short(later.chapters)).toEqual(["0 Intro", "40 Pricing"]);
    expect(later.added).toBe(later.chapters[1]);
    const first = withChapter(none, { time: 0.6, title: "Hello" });
    expect(short(first.chapters)).toEqual(["0 Hello"]);
  });

  it("adds none where one begins already, or the video is over", () => {
    for (const time of [59.5, 60, 60.9, 599.5]) {
      const { chapters, added } = withChapter(project(), { time, title: "X" });
      expect(added).toBeUndefined();
      expect(short(chapters)).toEqual(short(project().chapters!));
    }
  });

  it("moves one, but never past its neighbours", () => {
    const moved = (id: string, time: number) =>
      short(moveChapter(project(), id, time));
    expect(moved("Pricing", 80)[1]).toBe("80 Pricing");
    expect(moved("Pricing", 0)[1]).toBe("1 Pricing");
    expect(moved("Pricing", 700)[1]).toBe("199 Pricing");
    expect(moved("Goodbye", 700)[3]).toBe("599 Goodbye");
    expect(moved("Hello", 30)).toEqual(short(project().chapters!));
  });

  it("gives the time of a removed one to the one before it", () => {
    expect(short(withoutChapter(project(), "Hiring"))).toEqual([
      "0 Hello",
      "60 Pricing",
      "500 Goodbye",
    ]);
  });

  it("lets the next one begin with the video if the first is removed", () => {
    expect(short(withoutChapter(project(), "Hello"))).toEqual([
      "0 Pricing",
      "200 Hiring",
      "500 Goodbye",
    ]);
    const only = project({ chapters: [chapter(0, "Hello")] });
    expect(withoutChapter(only, "Hello")).toEqual([]);
  });

  it("gives one another title", () => {
    const [first, second] = renameChapter(
      project(),
      "Pricing",
      "What it costs",
    );
    expect(first).toBe(project().chapters && first);
    expect(second).toEqual({ id: "Pricing", time: 60, title: "What it costs" });
  });
});

describe("the chapters of a finished clip", () => {
  it("begin with the one that is running, at 0", () => {
    expect(short(chaptersIn(project(), clip(100, 550)))).toEqual([
      "0 Pricing",
      "100 Hiring",
      "400 Goodbye",
    ]);
    expect(short(chaptersOfSource(project()))).toEqual([
      "0 Hello",
      "60 Pricing",
      "200 Hiring",
      "500 Goodbye",
    ]);
  });

  it("leave out what a clip only has a bit of", () => {
    // Eight seconds of "Pricing" before it and seven of "Goodbye" behind it.
    expect(short(chaptersIn(project(), clip(192, 507)))).toEqual(["0 Hiring"]);
    expect(short(chaptersIn(project(), clip(190, 510)))).toEqual([
      "0 Pricing",
      "10 Hiring",
      "310 Goodbye",
    ]);
  });

  it("have short ones that are there as a whole", () => {
    const quick = project({
      chapters: [
        ...[chapter(0, "Hello"), chapter(60, "A tip"), chapter(64, "Pricing")],
        // Nobody could go there.
        ...[chapter(200, "Slip"), chapter(200.6, "Hiring")],
      ],
    });
    expect(short(chaptersIn(quick, clip(0, 600)))).toEqual([
      "0 Hello",
      "60 A tip",
      "64 Pricing",
      "200.6 Hiring",
    ]);
    expect(short(chaptersIn(quick, clip(62, 600)))).toEqual([
      "0 Pricing",
      "138.6 Hiring",
    ]);
  });

  it("count what is seen, without what was cut out", () => {
    const tight = clip(0, 600, { cuts: [cut(10, 30), cut(70, 100)] });
    expect(short(chaptersIn(project(), tight))).toEqual([
      "0 Hello",
      "40 Pricing",
      "150 Hiring",
      "450 Goodbye",
    ]);
    const fast = clip(0, 600, { speed: 2 });
    expect(short(chaptersIn(project(), fast))).toEqual([
      "0 Hello",
      "30 Pricing",
      "100 Hiring",
      "250 Goodbye",
    ]);
  });

  it("leave out those that are cut out as a whole", () => {
    const without = clip(0, 600, { cuts: [cut(59.7, 200)] });
    expect(short(chaptersIn(project(), without))).toEqual([
      "0 Hello",
      "59.7 Hiring",
      "359.7 Goodbye",
    ]);
  });

  it("begin with an intro where the first one comes later", () => {
    const late = project({ chapters: [chapter(30, "Pricing")] });
    expect(short(chaptersOfSource(late))).toEqual(["0 Intro", "30 Pricing"]);
    const soon = project({ chapters: [chapter(8, "Pricing")] });
    expect(short(chaptersOfSource(soon))).toEqual(["0 Pricing"]);
  });

  it("have stars for words that nobody gets to hear", () => {
    const hidden = project({
      bleepList: ["Acme"],
      chapters: [chapter(0, "Working at Acme"), chapter(60, "")],
    });
    expect(short(chaptersOfSource(hidden))).toEqual([
      "0 Working at ****",
      "60 Chapter 2",
    ]);
    const one = clip(0, 600, { appearance: { bleepList: [] } });
    expect(short(chaptersIn(hidden, one))[0]).toBe("0 Working at Acme");
  });

  it("are none if there are none, or a clip has too little of any", () => {
    expect(chaptersIn(project({ chapters: [] }), clip(0, 600))).toEqual([]);
    expect(chaptersIn(project(), clip(100, 108))).toEqual([]);
  });

  it("are always in order, with at least a second for each", () => {
    let seed = 7;
    const random = (most: number) => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * most;
    };
    for (let round = 0; round < 300; round++) {
      const chapters = Array.from({ length: 12 }, (_, index) =>
        chapter(random(600), `Part ${index}`),
      );
      const start = random(300);
      const end = start + 5 + random(290);
      const cuts = Array.from({ length: 6 }, () => {
        const from = start + random(end - start);
        return cut(from, Math.min(end, from + 0.1 + random(40)));
      });
      const marks = chaptersIn(
        project({ chapters }),
        clip(start, end, { cuts }),
      );
      if (!marks.length) continue;
      expect(marks[0].time).toBe(0);
      marks.forEach(({ time }, index) => {
        if (index)
          expect(time - marks[index - 1].time).toBeGreaterThanOrEqual(0.999);
      });
    }
  });
});

describe("the gaps in a progress bar", () => {
  it("are where another chapter begins, as a share of the clip", () => {
    expect(chapterStops(project(), clip(0, 600))).toEqual([
      0.1,
      200 / 600,
      500 / 600,
    ]);
    const tight = clip(0, 600, { speed: 2, cuts: [cut(0, 100)] });
    expect(chapterStops(project(), tight)).toEqual([0.2, 0.8]);
    // Behind what comes before the first chapter, too.
    const late = project({ chapters: [chapter(150, "Pricing")] });
    expect(chapterStops(late, clip(0, 600))).toEqual([0.25]);
  });

  it("are none where a clip has one chapter, or none at all", () => {
    expect(chapterStops(project(), clip(70, 190))).toEqual([]);
    expect(chapterStops(project({ chapters: [] }), clip(0, 600))).toEqual([]);
    expect(
      chapterStops(project({ chapters: undefined }), clip(0, 600)),
    ).toEqual([]);
  });

  it("are only looked for again once something has changed", () => {
    const talk = project();
    const renamed: Project = { ...talk, name: "Another" };
    const all = clip(0, 600);
    const stops = chapterStops(talk, all);
    expect(chapterStops(renamed, all)).toBe(stops);
    const moved = moveChapter(talk, "Pricing", 120);
    expect(chapterStops({ ...talk, chapters: moved }, all)[0]).toBe(0.2);
    expect(chapterStops(talk, clip(0, 500))[0]).toBe(0.12);
    // A source can lose its end, and the last chapter with it.
    const shorter = { ...talk, duration: 500.5 };
    expect(chapterStops(talk, all)).toEqual(stops);
    expect(chapterStops(shorter, all)).toHaveLength(2);
  });
});

describe("rows for a description", () => {
  const marks: Mark[] = [
    { time: 0, title: "Hello" },
    { time: 66.9, title: "Pricing" },
    { time: 725, title: "Hiring" },
  ];

  it("say when each chapter begins", () => {
    expect(chapterRows(marks)).toBe("00:00 Hello\n01:06 Pricing\n12:05 Hiring");
  });

  it("have hours everywhere as soon as one of them needs them", () => {
    expect(chapterRows([...marks, { time: 3725, title: "Goodbye" }])).toBe(
      "00:00:00 Hello\n00:01:06 Pricing\n00:12:05 Hiring\n01:02:05 Goodbye",
    );
  });

  it("say what YouTube would not accept", () => {
    expect(chaptersProblem(marks, 800)).toBeUndefined();
    expect(chaptersProblem(marks.slice(1), 800)).toBe(
      "YouTube shows chapters only if there are at least three.",
    );
    const quick = [...marks, { time: 734.5, title: "Goodbye" }];
    expect(chaptersProblem(quick, 800)).toBe(
      "“Hiring” is too short. YouTube wants at least 10 seconds for each chapter.",
    );
    expect(chaptersProblem(marks, 734)).toMatch(/^“Hiring” is too short/);
    expect(chaptersProblem(marks, 735)).toBeUndefined();
    // What counts are the whole seconds that the rows have.
    const at = (...times: number[]) =>
      times.map((time) => ({ time, title: `At ${time}` }));
    expect(chaptersProblem(at(0, 10.9, 20.1), 60)).toBeUndefined();
    expect(chaptersProblem(at(0, 10.1, 19.9), 60)).toMatch(/^“At 10.1” is/);
  });

  it("say what Spotify would not accept for something without a picture", () => {
    const audioOnly = { audioOnly: true } as const;
    expect(chaptersProblem(marks, 800, audioOnly)).toBeUndefined();
    expect(chaptersProblem(marks, 750, audioOnly)).toBe(
      "“Hiring” is too short. Spotify wants at least 30 seconds for each chapter.",
    );
    expect(chaptersProblem([], 750, audioOnly)).toMatch(/^Spotify shows/);
  });

  it("go below what somebody has written", () => {
    expect(withChapterRows("", "00:00 Hello")).toBe("00:00 Hello");
    expect(withChapterRows("What we learned.\n\n", "00:00 Hello")).toBe(
      "What we learned.\n\n00:00 Hello",
    );
  });

  it("take the place of older ones, however these were written", () => {
    const rows = chapterRows(marks);
    for (const older of [
      "0:00 Hi\n1:05 Prices",
      "(00:00) Hi\n(01:05) Prices",
      "• 00:00 – Hi\n• 00:01:05 – Prices",
      "[0:00] Hi\n[1:05:10] Prices\n[1:20:10] Bye",
      "⏱️ 0:00 Hi\n⏱️ 1:05 Prices",
    ])
      expect(withChapterRows(`Read this.\n\n${older}\n\nThanks!`, rows)).toBe(
        `Read this.\n\n${rows}\n\nThanks!`,
      );
  });

  it("leave alone what is no list of chapters", () => {
    for (const text of [
      "We start at 10:30 every Monday.\n11:30 is lunch.",
      "10:30 is when we start.",
      "0:001 is no time\n0:002 neither",
      "3:4:5 is a ratio\n4:5:6 as well",
      "10:30\n11:30",
    ]) {
      expect(hasChapterRows(text), text).toBe(false);
      expect(withChapterRows(text, "00:00 Hello")).toBe(
        `${text}\n\n00:00 Hello`,
      );
    }
    expect(hasChapterRows("Hi!\n0:00 Hello\n1:06 Pricing")).toBe(true);
  });
});

describe("a clip of each chapter", () => {
  it("has the time and the name of the chapter", () => {
    const { clips, tooLong } = clipOfEachChapter(
      project({ chapters: [chapter(0, "Hello"), chapter(60, " ")] }),
    );
    expect(tooLong).toEqual([]);
    expect(clips.map(({ id, ...rest }) => ({ ...rest, hasId: !!id }))).toEqual([
      { title: "Hello", start: 0, end: 60, hasId: true },
      { title: "Chapter 2", start: 60, end: 600, hasId: true },
    ]);
  });

  it("is none where a video cannot be that long", () => {
    const long = project({
      duration: 5000,
      chapters: [chapter(0, "Hello"), chapter(60, "Everything else")],
    });
    const { clips, tooLong } = clipOfEachChapter(long);
    expect(clips.map(({ title }) => title)).toEqual(["Hello"]);
    expect(tooLong).toEqual(["Everything else"]);
    // There is no limit for what is only heard.
    const heard = clipOfEachChapter({ ...long, audioOnly: true });
    expect(heard.clips).toHaveLength(2);
    expect(heard.tooLong).toEqual([]);
  });

  it("leaves out what is no clip at all", () => {
    const { clips } = clipOfEachChapter(
      project({
        chapters: [chapter(0, "A"), chapter(10, "B"), chapter(10.1, "C")],
      }),
    );
    expect(clips.map(({ title }) => title)).toEqual(["A", "C"]);
  });
});

describe("chapters when videos change places", () => {
  const source = project({
    duration: 300,
    parts: [
      { name: "One.mp4", start: 0 },
      { name: "Two.mp4", start: 100 },
      { name: "Three.mp4", start: 200 },
    ],
    chapters: [
      chapter(0, "Bread"),
      chapter(150, "Bikes"),
      chapter(250, "Rent"),
    ],
  });

  it("go along with what they are about", () => {
    const moved = movedChapters(source, movesFor(source, [2, 0, 1]));
    expect(short(moved)).toEqual([
      "0 Bikes",
      "50 Rent",
      "100 Bread",
      "250 Bikes",
    ]);
    // What goes on somewhere else is a chapter of its own.
    expect(new Set(moved.map(({ id }) => id)).size).toBe(4);
    expect(moved.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["Bread", "Bikes", "Rent"]),
    );
  });

  it("leave no bit of one behind that nobody could go to", () => {
    const early = {
      ...source,
      chapters: [
        ...[chapter(0, "Bread"), chapter(199.5, "Bikes"), chapter(250, "Rent")],
      ],
    };
    // Half a second of the bikes is at the end of the second video.
    expect(short(movedChapters(early, movesFor(early, [2, 0, 1])))).toEqual([
      ...["0 Bikes", "50 Rent", "100 Bread"],
    ]);
  });

  it("are gone with the videos that they were in", () => {
    expect(short(movedChapters(source, movesFor(source, [0])))).toEqual([
      "0 Bread",
    ]);
    expect(short(movedChapters(source, movesFor(source, [0, 2])))).toEqual([
      "0 Bread",
      "100 Bikes",
      "150 Rent",
    ]);
  });

  it("have a place for what has come in", () => {
    const order = [0, { name: "New.mp4", duration: 40 }, 1, 2];
    const moved = movedChapters(source, movesFor(source, order), [
      { time: 100, title: "New" },
    ]);
    expect(short(moved)).toEqual([
      "0 Bread",
      "100 New",
      "140 Bread",
      "190 Bikes",
      "290 Rent",
    ]);
  });
});

describe("a list of chapters from somewhere else", () => {
  const read = (text: string, duration = 5000) =>
    short(readChapterRows(text, duration));

  it("can be written in many ways", () => {
    expect(read("00:00 Intro\n01:06 Pricing\n1:02:03 The end")).toEqual([
      ...["0 Intro", "66 Pricing", "3723 The end"],
    ]);
    expect(
      read(
        "(00:00) Intro\n(01:06) - Pricing: why?\n[02:18] – “What would you say?”",
      ),
    ).toEqual(["0 Intro", "66 Pricing: why?", "138 What would you say?"]);
    expect(
      read("Intro 0:00\nPricing - 1:06\nHiring (2:18)\nGoodbye | 3:39"),
    ).toEqual(["0 Intro", "66 Pricing", "138 Hiring", "219 Goodbye"]);
    expect(
      read("• 0:00 Intro\n• 1:06 – Pricing\n3. 2:18 Hiring\n4) 3:39 Bye"),
    ).toEqual(["0 Intro", "66 Pricing", "138 Hiring", "219 Bye"]);
  });

  it("can say when each of them ends", () => {
    expect(
      read("00:00 - 01:06 Intro\n01:06 - 02:18 Pricing\n02:18–03:39 Hiring"),
    ).toEqual(["0 Intro", "66 Pricing", "138 Hiring"]);
  });

  it("is told from what is written around it", () => {
    const description = [
      "In this video we talk about pricing in 16:9 and 9:16.",
      "See https://example.com/a:12:34",
      "0:00 ¿Qué hacer?",
      "1:06 🔥 Fire!",
      "2:18 #1 tip",
      "3:39 10 ways to win",
      "Call me at 555-01:23",
      "3. Hiring 04:18",
    ].join("\n");
    expect(read(description)).toEqual([
      ...["0 ¿Qué hacer?", "66 🔥 Fire!", "138 #1 tip"],
      "219 10 ways to win",
    ]);
  });

  it("has no times that are a part of something else", () => {
    const rows = [
      "0:00 Intro",
      "10:30am Breakfast",
      "12:30:99 Nothing",
      "20:18 Hiring",
    ];
    expect(read(rows.join("\n"))).toEqual(["0 Intro", "1218 Hiring"]);
    const behind = [
      "Intro 0:00",
      "See https://example.com/a:12:34",
      "Only 1.05:30",
      "We met at 10:30 to talk",
      "Hiring 20:18",
    ];
    expect(read(behind.join("\n"))).toEqual(["0 Intro", "1218 Hiring"]);
  });

  it("keeps titles in other scripts, and has times without any", () => {
    expect(
      read("00:00:00 開始\n00:01:06 料金\n00:02:18 「さようなら」"),
    ).toEqual([...["0 開始", "66 料金", "138 さようなら"]]);
    expect(read("0:00\n1:06")).toEqual(["0 ", "66 "]);
  });

  it("begins with the video, and ends before that does", () => {
    // Below three hours, some people only count minutes.
    expect(read("99:59 Too late\n72:15 Fine")).toEqual([
      ...["0 Intro", "4335 Fine"],
    ]);
    expect(read("0:07 Hello\n1:06 Pricing")).toEqual([
      ...["0 Hello", "66 Pricing"],
    ]);
    expect(read("Nothing to see here.")).toEqual([]);
  });
});

describe("chapters from elsewhere", () => {
  it("are at least a second apart, in order, and within a video", () => {
    const marks = [40, 0, 0.6, 1.2, 100, 59.5, -3, NaN].map((time) => ({
      time,
      title: `${time}`,
    }));
    expect(short(usableMarks(marks, 60))).toEqual(["0 0", "1.2 1.2", "40 40"]);
  });

  it("are never more than a project can have, with titles that fit", () => {
    const many = Array.from({ length: 900 }, (_, index) => ({
      time: 20 + index * 2,
      title: `  A\n${"title ".repeat(60)}`,
    }));
    const usable = usableMarks(many, 5000);
    expect(usable).toHaveLength(500);
    expect(usable[0]).toEqual({ time: 0, title: "Intro" });
    expect(usable[1].title).toMatch(/^A title title /);
    expect(usable[1].title.length).toBeLessThanOrEqual(200);
    expect(
      projectSchema.safeParse(
        project({ chapters: asChapters(usable), duration: 5000 }),
      ).success,
    ).toBe(true);
  });

  it("are those of a file, or one that is called like it", () => {
    const chapters = [
      { time: 0, title: "Hello" },
      { time: 12, title: "Rent" },
    ];
    expect(short(chaptersOfFile({ name: "a.mp4", chapters }, 100))).toEqual([
      ...["100 Hello", "112 Rent"],
    ]);
    const titled = { name: "Bike tour.mp4", title: "Our bikes" };
    expect(short(chaptersOfFile(titled, 7))).toEqual(["7 Our bikes"]);
    expect(short(chaptersOfFile({ name: "Bike tour.mp4" }, 7))).toEqual([
      "7 Bike tour",
    ]);
    expect(short(chaptersOfFile({ name: "IMG_2041.MOV" }, 0))).toEqual(["0 "]);
  });
});
