import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import type { AnalysisRun, Project } from "../src/lib/types";

/** Read the committed snapshot without adopting a revision or writing to storage. */
async function readStoredProject(page: Page, id: string) {
  return page.evaluate(
    (projectId) =>
      new Promise<{ project: Project; revision: number }>((resolve, reject) => {
        const request = indexedDB.open("openclip-studio");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction(
            ["metadata", "revisions"],
            "readonly",
          );
          const project = transaction.objectStore("metadata").get(projectId);
          const revision = transaction.objectStore("revisions").get(projectId);
          transaction.oncomplete = () => {
            database.close();
            if (!project.result) {
              reject(new Error("The expected saved project is missing."));
              return;
            }
            resolve({
              project: project.result as Project,
              revision: (revision.result as number | undefined) ?? 0,
            });
          };
          transaction.onabort = () => {
            database.close();
            reject(transaction.error ?? new Error("Project read aborted."));
          };
        };
      }),
    id,
  );
}

test("a conflicting AI result stays recoverable without overwriting another tab or making a second request", async ({
  page: tabB,
  context,
}) => {
  const apiKey = "test-paid-result-conflict-key";
  const generatedClip = {
    title: "The completed result belongs to tab B",
    start: 0,
    end: 20,
    score: 91,
    reason: "A complete, useful thought from the supplied transcript.",
    hook: "Keep this result even when its save conflicts.",
  };
  const providerUsage = {
    prompt_tokens: 321,
    completion_tokens: 87,
    cost: 0.0123,
  };
  const savedUsage = {
    promptTokens: 321,
    completionTokens: 87,
    cost: 0.0123,
  };
  let requests = 0;
  let releaseResponse!: () => void;
  const responseGate = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  // Every analysis request is intercepted; no provider request or charge occurs.
  await context.route("**/api/analyze", async (route) => {
    requests++;
    if (requests !== 1) {
      await route.fulfill({
        status: 500,
        json: { error: "A conflicted tab must not request another analysis." },
      });
      return;
    }
    await responseGate;
    await route.fulfill({
      json: { clips: [generatedClip], usage: providerUsage },
    });
  });

  let tabA: Page | undefined;
  try {
    await tabB.goto("/");
    await tabB.getByRole("button", { name: "Explore a sample" }).click();
    await tabB
      .getByRole("button", { name: "AI settings", exact: true })
      .click();
    await tabB.getByLabel("OpenRouter API key").fill(apiKey);
    await tabB.getByRole("button", { name: "Save settings" }).click();
    await tabB.getByRole("button", { name: "Find clips with AI" }).click();
    await tabB.getByRole("button", { name: "Find my clips" }).click();
    await expect.poll(() => requests).toBe(1);
    // Settle B's pending-run autosave before A adopts the same saved revision.
    await expect(
      tabB.getByText("Saved on this device", { exact: true }),
    ).toBeVisible();
    const projectUrl = tabB.url();
    const projectId = new URL(projectUrl).searchParams.get("project")!;
    const pending = await readStoredProject(tabB, projectId);
    expect(pending.project.analyses).toHaveLength(1);
    expect(pending.project.analyses![0].status).toBe("pending");
    const runId = pending.project.analyses![0].id;

    tabA = await context.newPage();
    await tabA.goto(projectUrl);
    const titleA = "Saved by tab A while the model was working";
    await tabA.getByLabel("Project name").fill(titleA);
    await expect(
      tabA.getByText("Saved on this device", { exact: true }),
    ).toBeVisible();
    const savedByA = await readStoredProject(tabA, projectId);
    expect(savedByA.project.name).toBe(titleA);
    expect(savedByA.revision).toBeGreaterThan(pending.revision);
    expect(savedByA.project.analyses).toEqual(pending.project.analyses);
    expect(savedByA.project.clips).toEqual(pending.project.clips);

    releaseResponse();
    const conflict = tabB
      .getByRole("alert")
      .filter({ hasText: "This project changed in another tab." });
    await expect(conflict).toBeVisible();
    await expect(
      tabB.getByRole("button", {
        name: new RegExp(generatedClip.title),
      }),
    ).toBeVisible();

    await tabB
      .getByRole("button", { name: "Analysis history", exact: true })
      .click();
    const notebook = tabB.getByRole("dialog", { name: "Your AI notebook" });
    const result = notebook.locator(".analysis-run").filter({
      hasText: generatedClip.title,
    });
    await expect(result.locator(".run-status")).toHaveText("complete");
    await expect(result).toContainText("321 input tokens");
    await expect(result).toContainText("87 output tokens");
    const archived = tabB.waitForEvent("download");
    await result.getByRole("button", { name: "Download result JSON" }).click();
    const archiveText = await fs.readFile(
      (await (await archived).path())!,
      "utf8",
    );
    const archive = JSON.parse(archiveText) as {
      kind: string;
      run: AnalysisRun;
    };
    expect(archive.kind).toBe("analysis-result");
    expect(archive.run).toMatchObject({
      id: runId,
      status: "complete",
      usage: savedUsage,
      clips: [generatedClip],
    });
    expect(archiveText).not.toContain(apiKey);
    await notebook.getByRole("button", { name: "Close dialog" }).click();

    // A later autosave must also remain blocked without erasing the local result.
    const localTitle = "Tab B's unsaved edits and completed AI result";
    await tabB.getByLabel("Project name").fill(localTitle);
    await expect(
      tabB.getByText("Changes in another tab", { exact: true }),
    ).toBeVisible();
    const downloaded = tabB.waitForEvent("download");
    await conflict.getByRole("button", { name: "Back up my edits" }).click();
    const backupText = await fs.readFile(
      (await (await downloaded).path())!,
      "utf8",
    );
    const backup = JSON.parse(backupText) as Project;
    expect(backup.name).toBe(localTitle);
    expect(backup.analyses).toHaveLength(1);
    expect(backup.analyses![0]).toMatchObject({
      id: runId,
      status: "complete",
      usage: savedUsage,
      clips: [generatedClip],
    });
    expect(backup.clips).toHaveLength(pending.project.clips.length + 1);
    expect(backup.clips.at(-1)).toMatchObject(generatedClip);
    expect(backupText).not.toContain(apiKey);
    expect(await readStoredProject(tabA, projectId)).toEqual(savedByA);

    await tabB.getByRole("button", { name: "Find clips with AI" }).click();
    await tabB.getByRole("button", { name: "Find my clips" }).click();
    await expect(
      tabB
        .getByRole("dialog", { name: "Find the moments that matter" })
        .getByRole("alert"),
    ).toContainText("changed in another tab");
    expect(requests).toBe(1);
    const finalStored = await readStoredProject(tabA, projectId);
    expect(finalStored).toEqual(savedByA);
    expect(finalStored.project.analyses![0].status).toBe("pending");
    expect(finalStored.project.clips).not.toContainEqual(
      expect.objectContaining({ title: generatedClip.title }),
    );
  } finally {
    releaseResponse();
    await tabA?.close();
  }
});
