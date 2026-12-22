import { expect, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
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
/** Red on the left and blue on the right. */
const RED_AND_BLUE = {
  width: 960,
  height: 540,
  boxes: ["x=480:y=0:w=480:h=540:color=0x0000ff"],
};
/** Opens a talk between them, with its video. No real search looks for faces. */
export async function openTalk(
  page: Page,
  testInfo: TestInfo,
  changes: Partial<Project> = {},
  /** A red picture with boxes on it. */
  { width, height, boxes } = RED_AND_BLUE,
) {
  await fakeFaceWorkers(page);
  const source = testInfo.outputPath("talk.mp4");
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y"],
    ...["-f", "lavfi", "-i"],
    [
      `color=c=0xff0000:size=${width}x${height}:rate=30:duration=12`,
      ...boxes.map((box) => `drawbox=${box}:t=fill`),
    ].join(),
    // A tone, to have some sound.
    ...["-f", "lavfi", "-i", "sine=frequency=330:duration=12"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"],
    ...["-movflags", "+faststart", source],
  ]);
  const project: Project = {
    ...createProject("Two people", 12, "talk.mp4", width, height),
    captionStyle: "none",
    ...changes,
  };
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
    .setInputFiles(source);
  await expect(
    page.getByText("Source video attached.", { exact: true }),
  ).toBeVisible();
  return project;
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
