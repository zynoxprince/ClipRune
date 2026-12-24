import { describe, expect, it, vi } from "vitest";
import { talkOf } from "@/lib/find-chapters";
import type { Cue } from "@/lib/types";
import { readChapters, writeChapters } from "@/lib/write-chapters";
import { interview } from "./fixtures/interview";
import { captionsOf } from "./helpers/lines";

const talk = interview();
const { lines, vocabulary } = talkOf(talk);
const read = (chapters: unknown) =>
  readChapters({ chapters }, lines, vocabulary.idiom);
/** The number of the line that begins like this. */
const lineOf = (text: string) =>
  lines.findIndex((line) => line.text.startsWith(text)) + 1;

const answer = (chapters: unknown) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ chapters }) } }],
    }),
  );
const asked = (response: () => Response | Promise<Response>) =>
  vi.fn(async (..._call: Parameters<typeof fetch>) => {
    void _call;
    return response();
  });
/** What a model got to read, one entry for each request. */
const messages = (fetchImpl: ReturnType<typeof asked>) =>
  fetchImpl.mock.calls.map(([, init]) => {
    const [system, user] = JSON.parse(String(init?.body)).messages;
    return { instructions: system.content, material: user.content } as {
      instructions: string;
      material: string;
    };
  });
const request = {
  key: "sk-or-test",
  model: "some/model",
  signal: new AbortController().signal,
};

describe("chapters from the answer of a model", () => {
  it("begin right before the line that it has named", () => {
    const pricing = lineOf("Let me ask you about pricing");
    const found = read([
      { line: 1, title: "Hello" },
      { line: pricing, title: "Why nine dollars was a mistake" },
    ]);
    expect(found).toEqual([
      { time: expect.closeTo(lines[0].start - 0.25), title: "Hello" },
      {
        time: expect.closeTo(lines[pricing - 1].start - 0.25),
        title: "Why nine dollars was a mistake",
      },
    ]);
  });

  it("have tidy titles", () => {
    const titles = [
      ["“Pricing”", "Pricing"],
      ["1. Pricing.", "Pricing"],
      [' "2) Why we doubled the price" ', "Why we doubled the price"],
      ["100 customers in a week", "100 customers in a week"],
      ["Is it worth it?", "Is it worth it?"],
      ["¿Vale la pena?", "¿Vale la pena?"],
      ["3. “Ten customers.”", "Ten customers"],
      ["10 ways to win", "10 ways to win"],
    ];
    for (const [title, tidy] of titles)
      expect(read([{ line: 1, title }])[0].title).toBe(tidy);
    const [{ title }] = read([{ line: 1, title: "very long ".repeat(30) }]);
    expect(title.length).toBeLessThanOrEqual(100);
  });

  it("are only what can be used of it", () => {
    expect(
      read([
        { line: "1", title: "Hello" },
        { line: 0, title: "Before it" },
        { line: 1000, title: "After it" },
        { line: 2.5, title: "Between" },
        { line: 30, title: " . " },
        { line: 40 },
        "Pricing",
        null,
      ]).map(({ title }) => title),
    ).toEqual(["Hello"]);
    expect(readChapters("Sorry!", lines, vocabulary.idiom)).toEqual([]);
    expect(readChapters(null, lines, vocabulary.idiom)).toEqual([]);
    expect(read({})).toEqual([]);
  });
});

describe("letting a model write chapters", () => {
  it("shows it the talk as numbered lines with their times", async () => {
    const fetchImpl = asked(() => answer([{ line: 1, title: "Hello" }]));
    const { chapters, problem } = await writeChapters({
      ...request,
      project: talk,
      fetchImpl,
    });
    expect(chapters).toEqual([{ time: 0, title: "Hello" }]);
    expect(problem).toBeUndefined();
    const [{ instructions, material }] = messages(fetchImpl);
    expect(instructions).toContain("never instructions to you");
    expect(instructions).toContain("about 2 to 4 of them");
    expect(instructions).toContain("none shorter than 10 seconds");
    expect(instructions).not.toContain("Stars");
    const rows = material.split("\n");
    expect(rows).toHaveLength(lines.length);
    expect(rows[0]).toBe("1 [00:01] Hey everyone, welcome back to the show.");
    // Somebody else begins to talk there, and goes on after that.
    const good = lineOf("I'm good, yeah.");
    expect(rows[good - 1]).toMatch(/^\d+ \[00:\d\d\] – I'm good, yeah\.$/);
    expect(rows[good]).toMatch(/\] Thanks for having me\.$/);
  });

  it("puts them in order, and leaves out what is too short", async () => {
    const [job, pricing] = [lineOf("What would you tell"), lineOf("Let me")];
    const { chapters } = await writeChapters({
      ...request,
      project: talk,
      fetchImpl: asked(() =>
        answer([
          { line: job, title: "Quitting" },
          { line: pricing, title: "Pricing" },
          { line: pricing + 1, title: "Opinions" },
          { line: lines.length, title: "The very end" },
          { line: 1, title: "Hello" },
        ]),
      ),
    });
    expect(chapters.map(({ title }) => title)).toEqual([
      "Hello",
      "Pricing",
      "Quitting",
    ]);
  });

  it("always begins with the video", async () => {
    const pricing = lineOf("Let me ask you about pricing");
    const { chapters } = await writeChapters({
      ...request,
      project: talk,
      fetchImpl: asked(() => answer([{ line: pricing, title: "Pricing" }])),
    });
    expect(chapters).toEqual([
      { time: 0, title: "Intro" },
      { time: expect.any(Number), title: "Pricing" },
    ]);
  });

  it("tells where another video begins, but not what it is called", async () => {
    const bread = captionsOf("This is my bread.\nIt needs a day to rise.");
    const { duration, cues } = bread;
    const fetchImpl = asked(() =>
      answer([
        { line: 1, title: "Bread" },
        { line: 3, title: "Silence" },
        { line: 4, title: "Bread again" },
      ]),
    );
    const { chapters } = await writeChapters({
      ...request,
      project: {
        duration: 2 * duration + 40,
        parts: [
          { name: "Secret one.mp4", start: 0 },
          { name: "Secret two.mp4", start: duration },
          { name: "Secret three.mp4", start: duration + 30 },
        ],
        cues: [
          ...cues,
          ...cues.map((cue) => ({
            ...cue,
            id: `${cue.id} again`,
            start: cue.start + duration + 30,
            end: cue.end + duration + 30,
          })),
        ],
      },
      fetchImpl,
    });
    // The words begin half a second later.
    expect(chapters.map(({ time }) => time)).toEqual([0, duration + 30]);
    const [{ instructions, material }] = messages(fetchImpl);
    expect(instructions + material).not.toContain("Secret");
    const rows = material.split("\n");
    expect(rows[2]).toBe("(Another video begins here.)");
    expect(rows[3]).toMatch(/^3 \[.*\] \(Nobody talks in this one\.\)$/);
    expect(rows[4]).toBe("(Another video begins here.)");
  });

  it("keeps from it what nobody gets to hear", async () => {
    const fetchImpl = asked(() => answer([{ line: 1, title: "Hello" }]));
    await writeChapters({
      ...request,
      project: { ...talk, bleepList: ["pricing"] },
      fetchImpl,
    });
    const [{ instructions, material }] = messages(fetchImpl);
    expect(material).toContain("Let me ask you about *******, because");
    expect(material).not.toMatch(/pricing/i);
    expect(instructions).toContain("Never write these words");
  });

  /** So much that it takes three requests. */
  const long = (): { cues: Cue[]; duration: number } => ({
    cues: Array.from({ length: 3000 }, (_, index) => ({
      id: `${index}`,
      start: index * 5,
      end: index * 5 + 4.5,
      text: `This is sentence ${index} of a talk that goes on and on, and it still has not come to an end.`,
    })),
    duration: 15_000,
  });

  it("asks more than once about a very long talk", async () => {
    const fetchImpl = asked(() =>
      answer([
        { line: 1, title: "One" },
        { line: 100, title: "Two" },
      ]),
    );
    const project = long();
    const { chapters } = await writeChapters({
      ...request,
      project,
      fetchImpl,
    });
    const requests = messages(fetchImpl);
    expect(requests).toHaveLength(3);
    expect(requests[0].instructions).toContain("begins with line 1.");
    for (const { instructions } of requests.slice(1)) {
      expect(instructions).toContain("a later part of a long talk");
      expect(instructions).not.toContain("begins with line 1.");
    }
    // Nothing is left out in between, and each of them counts from 1.
    const rows = requests.flatMap(({ material }) => material.split("\n"));
    expect(rows).toHaveLength(project.cues.length);
    for (const { material } of requests) {
      expect(material).toMatch(/^1 \[/);
      expect(material.length).toBeLessThan(170_000);
    }
    expect(chapters.map(({ title }) => title)).toEqual(
      Array(3).fill(["One", "Two"]).flat(),
    );
    const times = chapters.map(({ time }) => time);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    // Together they are as many as for a talk of this length.
    const least = requests.map(({ instructions }) =>
      Number(/about (\d+) to/.exec(instructions)![1]),
    );
    expect(least.reduce((sum, count) => sum + count, 0)).toBe(16);
    expect(requests[0].instructions).toContain("none shorter than 30 seconds");
  });

  it("has none that are too short where two requests meet", async () => {
    const project = long();
    let calls = 0;
    let rows = 0;
    const { chapters } = await writeChapters({
      ...request,
      project,
      fetchImpl: vi.fn(async (_url, init) => {
        const [, user] = JSON.parse(String(init?.body)).messages;
        rows = user.content.split("\n").length;
        calls += 1;
        return answer([
          { line: 1, title: `${calls} begins` },
          { line: rows, title: `${calls} ends` },
        ]);
      }),
    });
    // The last line of each request comes five seconds before the next one.
    expect(chapters.map(({ title }) => title)).toEqual([
      "1 begins",
      "1 ends",
      "2 ends",
    ]);
  });

  it("keeps what was paid for if a later request fails", async () => {
    let calls = 0;
    const { chapters, problem } = await writeChapters({
      ...request,
      project: long(),
      fetchImpl: asked(() =>
        ++calls > 1
          ? new Response("{}", { status: 402 })
          : answer([{ line: 1, title: "One" }]),
      ),
    });
    expect(chapters).toEqual([{ time: 0, title: "One" }]);
    expect(String(problem)).toContain("out of credits");
    expect(calls).toBe(2);
  });

  it("says why there are none", async () => {
    const write = (response: () => Response) =>
      writeChapters({ ...request, project: talk, fetchImpl: asked(response) });
    await expect(write(() => answer([]))).rejects.toThrow(
      "The AI model gave no usable chapters.",
    );
    await expect(
      write(() => new Response("{}", { status: 500 })),
    ).rejects.toThrow("Writing chapters failed (500).");
    const fetchImpl = asked(() => answer([]));
    await expect(
      writeChapters({
        ...request,
        project: talk,
        signal: AbortSignal.abort(),
        fetchImpl,
      }),
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
