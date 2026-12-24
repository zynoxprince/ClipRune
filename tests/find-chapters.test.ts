import { describe, expect, it } from "vitest";
import type { Mark } from "@/lib/chapters";
import { findChapters, titleAt } from "@/lib/find-chapters";
import type { Cue, Part } from "@/lib/types";
import { interview } from "./fixtures/interview";
import { captionsOf } from "./helpers/lines";

const short = (chapters: readonly Mark[]) =>
  chapters.map(({ time, title }) => `${Number(time.toFixed(2))} ${title}`);
const names = (chapters: readonly Mark[]) => chapters.map(({ title }) => title);
/** One after the other in a source of several videos. */
function together(
  videos: readonly { name: string; cues: readonly Cue[]; duration: number }[],
) {
  const parts: Part[] = [];
  const cues: Cue[] = [];
  let duration = 0;
  for (const video of videos) {
    parts.push({ name: video.name, start: duration });
    for (const cue of video.cues)
      cues.push({
        ...cue,
        id: `${parts.length} ${cue.id}`,
        start: cue.start + duration,
        end: cue.end + duration,
      });
    duration += video.duration;
  }
  return { cues, duration, parts };
}

const GARDEN = `Do you want to grow tomatoes on a balcony?
  I failed at this for three years, so here is what finally worked.
  ---
  Step one, the pot.
  The pot has to be deep, because tomato roots go down half a meter.
  A small pot dries out by noon, and a dry pot kills the plant.
  Buy a pot with holes, or drill holes into a bucket, a bucket is a fine pot.
  ---
  Step two, the soil.
  Cheap soil is mostly bark, and bark does not hold water.
  Mix the soil with compost, one third compost and two thirds soil.
  Fresh soil every year, because old soil carries diseases.
  ---
  Step three, water.
  Water in the morning, never on the leaves.
  If the leaves get water at night, you get fungus, and fungus spreads in two days.
  Two liters of water a day in July, even if it looks fine.`;
const BREAD = `This is my sourdough bread.
  The bread needs a starter, and the starter needs flour.
  Feed the starter every day.
  The bread rises for twelve hours in the fridge.`;
const BIKE = `Hi, I'm at the bicycle shop today.
  This bicycle has a broken chain.
  A chain lasts three thousand kilometers.
  Clean the chain and the bicycle runs like new.`;

describe("the chapters of a talk", () => {
  it("begin with the questions and topics of an interview", () => {
    const talk = interview();
    const found = findChapters(talk);
    expect(names(found)).toEqual([
      "Intro",
      "How did you get your first ten customers?",
      "Pricing",
      "What would you tell somebody who wants to quit their job tomorrow?",
      "Outro",
    ]);
    // Right before these words, but after what was said before them.
    for (const { time } of found.slice(1)) {
      const next = talk.cues.findIndex(({ start }) => start >= time);
      expect(talk.cues[next].start - time).toBeCloseTo(0.25);
      expect(talk.cues[next - 1].end).toBeLessThanOrEqual(time);
    }
    expect(found[0].time).toBe(0);
  });

  it("count questions of whoever talks first", () => {
    const { cues, duration } = interview();
    const others = cues.map((cue) => ({ ...cue, speaker: 1 - cue.speaker! }));
    expect(findChapters({ cues: others, duration })).toEqual(
      findChapters({ cues, duration }),
    );
  });

  it("are found without punctuation, too", () => {
    const { cues, duration } = interview();
    const plain = cues.map(({ speaker, text, ...cue }) => ({
      ...cue,
      text: text.toLowerCase().replace(/[.,?!']/g, ""),
      ...(speaker === undefined && { speaker }),
    }));
    expect(short(findChapters({ cues: plain, duration }))).toEqual([
      "0 Intro",
      "66.54 Pricing",
      "138.68 Job and fear",
      "219.33 Outro",
    ]);
  });

  it("are the steps of a list, however short they are", () => {
    const found = findChapters(captionsOf(GARDEN));
    expect(names(found)).toEqual([
      "Step one, the pot",
      "Step two, the soil",
      "Step three, water",
    ]);
  });

  it("are no arguments that somebody counts", () => {
    const found = findChapters(
      captionsOf(`My first point is the rent, because the rent went up twice.
      The second point is the rent as well, since nobody told us about the rent.
      The first point was only about money, the second point is about trust.
      A third point is that the rent will go up again.
      The second point is the one that hurts, the rent is not the problem.`),
    );
    expect(found).toHaveLength(1);
  });

  it("are found in languages that have no spaces between words", () => {
    const found = findChapters(
      captionsOf(
        `皆さん、こんにちは。今日はラーメンの作り方についてお話しします。
        ラーメンのスープは一番大切です。
        スープには鶏ガラと昆布を使います。
        昆布は前の日から水に入れておきます。
        鶏ガラを三時間ゆっくり煮ると、スープが透明になります。
        スープが濁ったら、火が強すぎます。
        麺は細い麺が好きです。
        麺を茹でる時間は二分だけです。
        ---
        次は、ピアノの練習についてです。
        ピアノは毎日少しずつ練習します。
        私は四十歳でピアノを始めました。
        先生は、ゆっくり弾きなさいと言いました。
        ピアノの練習は十五分でも十分です。
        毎日の練習で指が動くようになります。
        楽譜が読めなくても、ピアノは楽しいです。
        ---
        最後に、電車の旅の話をします。
        去年の夏、北海道を電車で旅しました。
        電車の窓から海が見えました。
        駅で駅弁を買って、電車の中で食べました。
        電車の旅は飛行機より時間がかかりますが、景色が違います。
        次の夏も電車で旅をしたいです。`,
        { hasSpaces: false },
      ),
    );
    expect(found).toHaveLength(3);
    expect(
      names(found).map((title) => /スープ|ピアノ|電車/.exec(title)?.[0]),
    ).toEqual(["スープ", "ピアノ", "電車"]);
  });

  it("have hellos and goodbyes apart from what people look for", () => {
    const [hello, goodbye] = [
      `Hey everyone, welcome back to my channel.
      It is so good to see all of you here today, and I hope you are well.
      My voice is a little tired, but we will get through this.`,
      `That's it for today, thanks for watching.
      If you liked this video, please subscribe and leave a comment.
      See you next time, take care and goodbye.`,
    ];
    const talk = (hello: string, goodbye: string) =>
      names(
        findChapters(
          captionsOf(`${hello}
            Let's talk about sourdough bread.
            ${BREAD}
            Good bread takes time, and good flour helps the bread.
            Without salt, no bread tastes like anything, so salt the dough early.
            The dough should feel soft, and a wet dough makes a light bread.
            ---
            Now let's talk about my bicycle.
            ${BIKE.split("\n").slice(1).join("\n")}
            My bicycle is twelve years old, and the chain is new.
            On Sundays I ride this bicycle to the lake with my daughter.
            Her bicycle is red, and her chain has never been oiled.
            ${goodbye}`),
        ),
      );
    expect(talk(hello, goodbye)).toEqual([
      "Intro",
      "Sourdough bread",
      "Bicycle",
      "Outro",
    ]);
    // These are too short to be chapters of their own.
    expect(talk("Hi everyone.", "Thanks for watching.")).toEqual([
      "Sourdough bread",
      "Bicycle",
    ]);
    // And this is no hello, nor a goodbye.
    expect(
      talk(
        `My grandfather baked for the whole village until he was eighty.
        He got up at two every night, and he never once complained about it.
        I still have his old wooden table.`,
        `Thanks for asking about the lights, I made these lights myself.
        The lights run on a small battery under the seat of the bicycle.
        The battery lasts for a week if I ride home before dark.
        And in the winter I take a second battery with me.`,
      ),
    ).toEqual(["Sourdough bread", "Bicycle"]);
  });
});

describe("the chapters of several videos", () => {
  const [bread, bike] = [captionsOf(BREAD), captionsOf(BIKE)];

  it("begin where another video does", () => {
    const source = together([
      { ...bread, name: "sourdough.mp4" },
      { ...bike, name: "repairs.mp4" },
    ]);
    const found = findChapters(source);
    expect(found.map(({ time }) => time)).toEqual([0, bread.duration]);
  });

  it("have the name of a video in which nobody talks", () => {
    const source = together([
      { ...bread, name: "sourdough.mp4" },
      { cues: [], duration: 40, name: "Sunset at the lake.mp4" },
      { cues: [], duration: 40, name: "IMG_2041.MOV" },
      { ...bike, name: "repairs.mp4" },
    ]);
    const found = short(findChapters(source));
    expect(found).toHaveLength(4);
    expect(found[1]).toBe(`${bread.duration} Sunset at the lake`);
    // Nobody has given that one a name.
    expect(found[2]).toBe(`${bread.duration + 40} Video 3`);
  });

  it("are there even if nobody talks at all", () => {
    const source = together([
      { cues: [], duration: 40, name: "The lake.mp4" },
      { cues: [], duration: 40, name: "The forest.mp4" },
    ]);
    expect(short(findChapters(source))).toEqual([
      "0 The lake",
      "40 The forest",
    ]);
  });
});

describe("a source where hardly anything is said", () => {
  it("has no chapters without any words", () => {
    expect(findChapters({ cues: [], duration: 60 })).toEqual([]);
    const music = [{ id: "a", start: 1, end: 2, text: "♪♪" }];
    expect(findChapters({ cues: music, duration: 60 })).toEqual([]);
  });

  it("is a single chapter with a few of them", () => {
    const cues = [{ id: "a", start: 1, end: 2, text: "Yeah." }];
    expect(short(findChapters({ cues, duration: 60 }))).toEqual(["0 Yeah"]);
  });
});

describe("words that nobody gets to hear", () => {
  it("are in no title, whoever has asked for it", () => {
    const project = { ...interview(), bleepList: ["pricing"] };
    const titles = findChapters(project).map(({ title }) => title);
    expect(titles.length).toBeGreaterThan(2);
    expect(titles.join()).not.toMatch(/pricing/i);
    const { start } = project.cues.find(({ text }) => /pricing/i.test(text))!;
    expect(titleAt(project, start, [0])).not.toMatch(/pricing/i);
  });
});

describe("the title for a chapter that somebody adds", () => {
  const talk = interview();
  const pricing = findChapters(talk)[2].time;

  it("is told by what is said from there on", () => {
    expect(titleAt(talk, pricing)).toBe("Pricing");
    expect(titleAt(talk, pricing, [0, 138])).toBe("Pricing");
  });

  it("does not go on into the next one", () => {
    const { cues } = talk;
    const job = cues.findIndex(({ text }) => /^Do you have a mor/.test(text));
    const next = cues[job + 3].start;
    expect(titleAt(talk, cues[job].start, [0, next])).toBe(
      "Do you have a morning routine?",
    );
  });

  it("is missing where nothing is said", () => {
    expect(titleAt(talk, talk.duration - 1)).toBeUndefined();
    expect(titleAt({ cues: [], duration: 60 }, 10)).toBeUndefined();
  });
});
