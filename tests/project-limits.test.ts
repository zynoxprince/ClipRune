import { describe, expect, it } from "vitest";
import { demoProject } from "../src/lib/demo";
import {
  PROJECT_LIMITS,
  projectLimitError,
  transcriptLimitError,
} from "../src/lib/project-limits";
import { projectSchema } from "../src/lib/storage";
import {
  readSubtitles,
  plainTextCues,
  reflowCues,
  splitCue,
  SubtitleLimitError,
} from "../src/lib/transcript";

describe("editor and backup limits", () => {
  it("rejects history that could restore clips or captions outside the source", () => {
    const project = demoProject();
    const analyses = [
      {
        id: "outside-analysis",
        createdAt: 1,
        model: "test/model",
        status: "complete" as const,
        focus: "",
        minDuration: 15,
        maxDuration: 60,
        count: 1,
        clips: [
          {
            id: "outside",
            title: "Outside source",
            start: 0,
            end: project.duration + 1,
          },
        ],
      },
    ];
    expect(projectSchema.safeParse({ ...project, analyses }).success).toBe(
      false,
    );
    analyses[0].clips[0].end = project.duration;
    expect(projectSchema.safeParse({ ...project, analyses }).success).toBe(
      true,
    );
    const translations = [
      {
        id: "outside-translation",
        createdAt: 1,
        model: "test/model",
        language: "Spanish" as const,
        status: "complete" as const,
        source: [
          { id: "caption", text: "Hello", start: 0, end: project.duration + 1 },
        ],
        translated: [{ id: "caption", text: "Hola" }],
      },
    ];
    expect(projectSchema.safeParse({ ...project, translations }).success).toBe(
      false,
    );
    translations[0].source[0].end = project.duration;
    expect(projectSchema.safeParse({ ...project, translations }).success).toBe(
      true,
    );
  });
  it("says which translation is too long", () => {
    const [first, second] = demoProject().cues;
    const long = "x".repeat(PROJECT_LIMITS.captionCharacters + 1);
    const cues = [first, { ...second, translated: { Spanish: long } }];
    const problem = transcriptLimitError(cues);
    expect(problem).toContain("Caption 2 in Spanish exceeds 20,000 characters");
    expect(projectSchema.safeParse({ ...demoProject(), cues }).success).toBe(
      false,
    );
    expect(transcriptLimitError([{ ...first, text: long }, second])).toMatch(
      /^Caption 1 exceeds/u,
    );
    expect(
      transcriptLimitError([
        { ...first, translated: { Spanish: long.slice(1), French: "Oui" } },
      ]),
    ).toBeUndefined();
  });
  it("restores an empty project name accepted by the editor", () => {
    const project = { ...demoProject(), name: "" };
    expect(projectSchema.parse(JSON.parse(JSON.stringify(project)))).toEqual(
      project,
    );
  });

  it("says when there is no room for more chapters", () => {
    const project = demoProject();
    const chapters = Array.from({ length: 501 }, (_, index) => ({
      id: `${index}`,
      time: index / 20,
      title: "",
    }));
    expect(projectLimitError({ ...project, chapters })).toBe(
      "A project can have up to 500 chapters. Remove some before you add more.",
    );
    const most = { ...project, chapters: chapters.slice(1) };
    expect(projectLimitError(most)).toBeUndefined();
    expect(projectSchema.safeParse(most).success).toBe(true);
  });

  it("says where many words to bleep belong", () => {
    const project = demoProject();
    const bleeps = Array.from(
      { length: PROJECT_LIMITS.bleeps },
      (_, index) => ({
        ...{ id: `${index}`, start: index / 100, end: index / 100 + 0.01 },
      }),
    );
    expect(projectLimitError({ ...project, bleeps })).toBeUndefined();
    const more = [...bleeps, { id: "more", start: 1, end: 2 }];
    expect(projectLimitError({ ...project, bleeps: more })).toContain(
      "Add the ones that come often to the list in Sound instead.",
    );
    expect(projectSchema.safeParse({ ...project, bleeps: more }).success).toBe(
      false,
    );
  });
  it("rejects oversized imported caption text without truncating it", () => {
    const project = demoProject();
    const text = "x".repeat(PROJECT_LIMITS.captionCharacters + 1);
    const cues = plainTextCues(text, project.duration);
    expect(cues).toHaveLength(1);
    expect(cues[0].text).toBe(text);
    expect(transcriptLimitError(cues)).toContain("Caption 1 exceeds 20,000");
    expect(projectSchema.safeParse({ ...project, cues }).success).toBe(false);

    const atLimit = plainTextCues(text.slice(1), project.duration);
    expect(transcriptLimitError(atLimit)).toBeUndefined();
    expect(projectSchema.safeParse({ ...project, cues: atLimit }).success).toBe(
      true,
    );
  });

  it("rejects a small subtitle file whose caption count exceeds backup limits", () => {
    const blocks = Array.from(
      { length: PROJECT_LIMITS.cues + 1 },
      (_, i) => `${i + 1}\n${i} --> ${i + 1}\nx`,
    );
    const source = blocks.join("\n\n");
    expect(new Blob([source]).size).toBeLessThan(2_000_000);
    expect(() => readSubtitles(source, 30_000)).toThrow(SubtitleLimitError);
    const { cues } = readSubtitles(
      blocks.slice(0, PROJECT_LIMITS.cues).join("\n\n"),
      30_000,
    );
    expect(cues).toHaveLength(PROJECT_LIMITS.cues);
    const atLimit = { ...demoProject(), duration: 30_000, cues };
    expect(projectLimitError(atLimit)).toBeUndefined();
    expect(projectSchema.safeParse(atLimit).success).toBe(true);
    const oversized = {
      ...atLimit,
      cues: [
        ...cues,
        { id: "overflow", start: 20_000, end: 20_001, text: "x" },
      ],
    };
    expect(transcriptLimitError(oversized.cues)).toContain(
      "up to 20,000 captions",
    );
    expect(projectSchema.safeParse(oversized).success).toBe(false);
  });

  it("checks the resulting caption count after a split or reflow", () => {
    const cues = Array.from({ length: PROJECT_LIMITS.cues }, (_, i) => ({
      id: String(i),
      start: i,
      end: i + 1,
      text:
        i === 0
          ? "one two three four five six seven eight nine ten eleven twelve thirteen"
          : "x",
    }));
    const parts = splitCue(cues[0], 0.5)!;
    expect(transcriptLimitError([...parts, ...cues.slice(1)])).toContain(
      "up to 20,000 captions",
    );
    expect(transcriptLimitError(reflowCues(cues))).toContain(
      "up to 20,000 captions",
    );
    expect(cues).toHaveLength(PROJECT_LIMITS.cues);
    expect(cues[0].end).toBe(1);
  });

  it("keeps clip and analysis history limits consistent with backup validation", () => {
    const base = demoProject();
    const clips = Array.from({ length: PROJECT_LIMITS.clips }, (_, i) => ({
      ...base.clips[0],
      id: String(i),
    }));
    const run = {
      id: "run",
      createdAt: 1,
      model: "test/model",
      status: "cancelled" as const,
      focus: "",
      minDuration: 15,
      maxDuration: 60,
      count: 1,
      clips: [],
    };
    const analyses = Array.from(
      { length: PROJECT_LIMITS.analysisRuns },
      (_, i) => ({
        ...run,
        id: String(i),
      }),
    );
    const project = { ...base, clips, analyses };
    expect(projectLimitError(project)).toBeUndefined();
    expect(projectSchema.safeParse(project).success).toBe(true);
    const extraClip = { ...project, clips: [...clips, base.clips[0]] };
    expect(projectLimitError(extraClip)).toContain("up to 1,000 clips");
    expect(projectSchema.safeParse(extraClip).success).toBe(false);
    const extraRun = { ...project, analyses: [...analyses, run] };
    expect(projectLimitError(extraRun)).toContain("up to 1,000 AI analyses");
    expect(projectSchema.safeParse(extraRun).success).toBe(false);
  });
});
