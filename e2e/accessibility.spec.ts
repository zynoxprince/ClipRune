import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const colorScheme of ["light", "dark"] as const)
  test.describe(`in the ${colorScheme}`, () => {
    test.use({ colorScheme });
    test("dashboard, editor, transcript, and dialogs meet automated accessibility checks", async ({
      page,
    }) => {
      const failures: { stage: string; id: string; targets: string[][] }[] = [];
      async function audit(stage: string) {
        const result = await new AxeBuilder({ page })
          .exclude("nextjs-portal")
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        for (const issue of result.violations)
          failures.push({
            stage,
            id: issue.id,
            targets: issue.nodes.map((n) => n.target as string[]),
          });
      }
      await page.goto("/");
      await expect(page.getByText("Loading your studio…")).not.toBeVisible();
      await audit("dashboard");
      await page
        .getByRole("button", { name: "Device storage", exact: true })
        .click();
      await audit("storage");
      await page.getByRole("button", { name: "Close dialog" }).click();
      await page.getByRole("button", { name: "Explore a sample" }).click();
      await expect(page.getByLabel("Project name")).toBeVisible();
      await audit("editor");
      await page
        .getByRole("button", { name: "Transcript", exact: true })
        .click();
      await audit("transcript");
      await page
        .getByRole("button", { name: "Translate captions", exact: true })
        .click();
      await audit("translation");
      for (const way of ["AI", "Copy and paste"]) {
        await page.getByRole("button", { name: way, exact: true }).click();
        await audit(`translation: ${way}`);
      }
      await page.getByRole("button", { name: "Close dialog" }).click();
      await page.getByRole("button", { name: "Export clip" }).click();
      await audit("export");
      await page.getByRole("button", { name: "Close dialog" }).click();
      await page
        .getByRole("button", { name: "AI settings", exact: true })
        .click();
      await audit("settings");
      await page.getByRole("button", { name: "Close dialog" }).click();
      await page.getByRole("button", { name: "Batch export" }).click();
      await audit("batch");
      await page.getByRole("button", { name: "Close dialog" }).click();
      await page
        .getByRole("button", { name: "New project", exact: true })
        .click();
      await audit("import");
      await page.getByRole("button", { name: "Close dialog" }).click();
      await page.getByRole("button", { name: "Replace", exact: true }).click();
      await audit("transcript import");
      await page.getByRole("button", { name: "Transcribe audio" }).click();
      await audit("speech recognition");
      expect(failures).toEqual([]);
    });
  });
