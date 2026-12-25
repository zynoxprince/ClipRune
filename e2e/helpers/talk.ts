import { expect, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { startsOf } from "../../src/lib/parts";
import { createProject, type Project } from "../../src/lib/types";
import { fakeFaceWorkers, type Somebody } from "./face-worker";

/** Two people at the sides of a wide picture, who take turns every 3 seconds. */
export const TWO: Somebody[] = [
  {
    path: [
      [0, 160],
      [12, 160],
    ],
    talks: [
      [0, 3],
      [6, 9],
    ],
  },
  {
    path: [
      [0, 800],
      [12, 800],
    ],
    talks: [
      [3, 6],
      [9, 12],
    ],
  },
];
/** A picture of one color with boxes on it. */
export type Film = {
  width: number;
  height: number;
  /** Red, if nothing else is wanted. */
  color?: string;
  /** What is heard all the time, in Hz. */
  tone?: number;
  /** A file with something else that is heard. */
  sound?: string;
  /** For FFmpeg's drawbox, which can also be told when to begin with it. */
  boxes?: readonly string[];
  /** How long it is. */
  seconds?: number;
  rate?: number;
};
/** Red on the left and blue on the right. */
const RED_AND_BLUE: Film = {
  width: 960,
  height: 540,
  boxes: ["x=480:y=0:w=480:h=540:color=0x0000ff"],
};
/** Makes a video with some sound, and returns where it is. */
export function makeFilm(
  testInfo: TestInfo,
  {
    width,
    height,
    color = "0xff0000",
    tone = 330,
    sound,
    boxes = [],
    seconds = 12,
    rate = 30,
  }: Film,
  name = "talk.mp4",
): string {
  const source = testInfo.outputPath(name);
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y"],
    ...["-f", "lavfi", "-i"],
    [
      `color=c=${color}:size=${width}x${height}:rate=${rate}:duration=${seconds}`,
      ...boxes.map((box) => `drawbox=${box}:t=fill`),
    ].join(),
    ...(sound
      ? ["-i", sound]
      : ["-f", "lavfi", "-i", `sine=frequency=${tone}:duration=${seconds}`]),
    ...(name.endsWith(".webm")
      ? ["-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", "-c:a", "libopus"]
      : ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]),
    ...["-shortest", "-movflags", "+faststart", source],
  ]);
  return source;
}
/** Restores a project from its file, and attaches what it is made of. */
export async function restore(page: Page, project: Project, films: string[]) {
  await fakeFaceWorkers(page);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page.getByLabel("Restore project file", { exact: true }).setInputFiles({
    name: "two.cliprune.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByLabel("Project name")).toHaveValue(project.name);
  await page
    .getByLabel("Reattach source video", { exact: true })
    .setInputFiles(films);
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  return project;
}
/** Opens a talk between them, with its video. No real search looks for faces. */
export function openTalk(
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
  film: Film = RED_AND_BLUE,
) {
  const { width, height, seconds = 12 } = film;
  const project: Project = {
    ...createProject("Two people", seconds, "talk.mp4", width, height),
    captionStyle: "none",
    ...changes,
  };
  return restore(page, project, [makeFilm(testInfo, film)]);
}
/** Opens a project of several videos, by the names of their files. */
export function openTrip(
  page: Page,
  testInfo: TestInfo,
  films: Record<string, Film>,
  changes: Partial<Project> = {},
) {
  const names = Object.keys(films);
  const [{ width, height }] = Object.values(films);
  const starts = startsOf(
    Object.values(films).map(({ seconds = 12 }) => seconds),
  );
  const project: Project = {
    ...createProject("Trip", starts.at(-1)!, "Trip.mp4", width, height),
    captionStyle: "none",
    parts: names.map((name, index) => ({ name, start: starts[index] })),
    ...changes,
  };
  return restore(
    page,
    project,
    names.map((name) => makeFilm(testInfo, films[name], name)),
  );
}

/** The project as its backup file has it. */
export async function backup(page: Page): Promise<Project> {
  const waiting = page.waitForEvent("download", {
    predicate: (download) =>
      download.suggestedFilename().endsWith(".cliprune.json"),
  });
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  return JSON.parse(await fs.readFile((await (await waiting).path())!, "utf8"));
}
