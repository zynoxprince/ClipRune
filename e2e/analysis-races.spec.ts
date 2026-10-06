import { test, expect } from "@playwright/test";
test("late analysis persistence preserves newer edits and the active dialog", async ({
  page,
}) => {
  await page.addInitScript(`{
    const delayed = new WeakSet();
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value,...rest) {
      if (this.name === 'metadata' && value.analyses?.some(run => run.status === 'complete')) {
        delayed.add(this.transaction);
        window.__completedWriteStarted = true;
      }
      return originalPut.call(this,value,...rest);
    };
    const originalAdd = IDBTransaction.prototype.addEventListener;
    IDBTransaction.prototype.addEventListener = function(type, listener, options) {
      const transaction = this;
      if (type === 'complete' && typeof listener === 'function') {
        return originalAdd.call(this,type,function(event) {
          if (delayed.has(transaction)) setTimeout(() => { window.__delayedCompletionReturned = true; listener.call(transaction,event); },1200);
          else listener.call(transaction,event);
        },options);
      }
      return originalAdd.call(this,type,listener,options);
    };
  }`);
  await page.goto("/");
  await page.getByRole("button", { name: "Explore a sample" }).click();
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.getByLabel("OpenRouter API key").fill("test-race-key-12345");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.route("**/api/analyze", (route) =>
    route.fulfill({
      json: {
        clips: [
          {
            title: "A generated moment",
            start: 0,
            end: 20,
            score: 85,
            reason: "Complete thought",
            hook: "Start here",
          },
        ],
      },
    }),
  );
  await page.getByRole("button", { name: "Find clips with AI" }).click();
  await page.getByRole("button", { name: "Find my clips" }).click();
  await page.waitForFunction("window.__completedWriteStarted === true");
  if (
    await page
      .getByRole("dialog", { name: "Find the moments that matter" })
      .isVisible()
  )
    await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByLabel("Project name").fill("Edited while saving AI results");
  await page.getByRole("button", { name: "AI settings", exact: true }).click();
  await page.waitForFunction("window.__delayedCompletionReturned === true");
  await expect(
    page.getByRole("dialog", { name: "Your AI, your choice" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Edited while saving AI results",
  );
  await expect(
    page.getByText("Saved on this device", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Edited while saving AI results",
  );
  await expect(
    page.getByRole("button", { name: "Clips 4", exact: true }),
  ).toBeVisible();
});
