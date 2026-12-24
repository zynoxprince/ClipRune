import { describe, expect, it } from "vitest";
import { clipTranscript, plainTranscript } from "@/lib/plain-transcript";
import type { Cue } from "@/lib/types";

const cue = (
  start: number,
  end: number,
  text: string,
  speaker?: number,
): Cue => ({ id: `${start}`, start, end, text, speaker });

describe("plain transcripts", () => {
  it("puts captions back together into sentences and paragraphs", () => {
    const text = plainTranscript([
      cue(0, 1, "Nobody tells you\nthis about"),
      cue(1, 2, "making coffee."),
      cue(2.2, 3, "It is the water."),
      cue(6, 7, "Let us  try it."),
    ]);
    expect(text).toBe(
      "Nobody tells you this about making coffee. It is the water.\n\nLet us try it.\n",
    );
  });

  it("starts a paragraph for each speaker, and says who and when", () => {
    const cues = [
      cue(0, 2, "What works?", 0),
      cue(2, 4, "Small steps.", 1),
      cue(4, 6, "Every day.", 1),
      cue(65, 66, "Thank you.", 0),
    ];
    expect(plainTranscript(cues, { times: true })).toBe(
      "[00:00] Speaker 1: What works?\n\n[00:02] Speaker 2: Small steps. Every day.\n\n[01:05] Speaker 1: Thank you.\n",
    );
    // A monologue needs no names.
    expect(plainTranscript(cues.slice(1, 3))).toBe("Small steps. Every day.\n");
  });

  it("breaks long speech between sentences, or anywhere without any", () => {
    const words = (count: number) => "word ".repeat(count).trim();
    const spoken = Array.from({ length: 20 }, (_, index) =>
      cue(index, index + 1, `${words(9)} end.`),
    );
    const paragraphs = plainTranscript(spoken).trim().split("\n\n");
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs.every((text) => text.endsWith("end."))).toBe(true);
    expect(paragraphs[0].split(" ")).toHaveLength(90);

    const unpunctuated = spoken.map((entry) => ({ ...entry, text: words(10) }));
    expect(
      plainTranscript(unpunctuated)
        .trim()
        .split("\n\n")
        .map((text) => text.split(" ").length),
    ).toEqual([140, 60]);
  });

  it("adds no spaces to languages that have none, but keeps those of others", () => {
    expect(
      plainTranscript([
        cue(0, 1, "これは水の"),
        cue(1, 2, "話です。"),
        cue(2, 3, "コーヒーは"),
        cue(3, 4, "Apple 製ではない。"),
      ]),
    ).toBe("これは水の話です。コーヒーは Apple 製ではない。\n");
    expect(plainTranscript([cue(0, 1, "물이"), cue(1, 2, "중요해요.")])).toBe(
      "물이 중요해요.\n",
    );
  });

  it("orders captions by time and ignores empty ones", () => {
    expect(
      plainTranscript([
        cue(2.5, 4, "Second."),
        cue(1, 2, "  "),
        cue(0, 1, "First."),
      ]),
    ).toBe("First. Second.\n");
    expect(plainTranscript([])).toBe("");
  });

  it("calls people by their names", () => {
    const cues = [
      { ...cue(0, 1, "Hi."), speaker: 0 },
      { ...cue(1, 2, "Hello."), speaker: 1 },
    ];
    const speakers = [{ name: "Anna" }];
    expect(plainTranscript(cues, { speakers, times: true })).toBe(
      "[00:00] Anna: Hi.\n\n[00:01] Speaker 2: Hello.\n",
    );
    expect(plainTranscript(cues.slice(0, 1), { speakers })).toBe("Hi.\n");
    const clip = { start: 0, end: 2 };
    expect(clipTranscript({ cues, speakers }, clip)).toBe(
      "Anna: Hi.\n\nSpeaker 2: Hello.\n",
    );
  });

  it("has only the words a finished clip has", () => {
    const project = {
      cues: [
        cue(0, 2, "Before the clip."),
        cue(10, 12, "This stays."),
        cue(12, 14, "This was cut."),
        cue(14, 16, "This stays too."),
        cue(30, 32, "After the clip."),
      ],
    };
    const clip = {
      start: 10,
      end: 20,
      cuts: [{ start: 12, end: 14, kind: "manual" as const }],
    };
    expect(clipTranscript(project, clip)).toBe("This stays. This stays too.\n");
    expect(clipTranscript({ ...project, bleepList: ["stays"] }, clip)).toBe(
      "This *****. This ***** too.\n",
    );
  });

  it("is in the language of the video, or in any other one", () => {
    const said = (start: number, text: string, spanish?: string) => ({
      ...cue(start, start + 2, text),
      ...(spanish && { translated: { Spanish: spanish } }),
    });
    const project = {
      cues: [said(0, "We open", "Abrimos"), said(2, "at nine.")],
      captionLanguage: "Spanish" as const,
    };
    const clip = { start: 0, end: 4 };
    expect(clipTranscript(project, clip)).toBe("Abrimos at nine.\n");
    expect(clipTranscript(project, clip, "original")).toBe(
      "We open at nine.\n",
    );
    expect(
      clipTranscript(
        { ...project, captionLanguage: undefined },
        clip,
        "Spanish",
      ),
    ).toBe("Abrimos at nine.\n");
  });
});
