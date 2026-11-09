import { test, expect, type Page } from "@playwright/test";

async function savedSnapshot(page: Page, id: string) {
  return page.evaluate(async (projectId) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("cliprune-studio");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const transaction = database.transaction(
        ["metadata", "revisions"],
        "readonly",
      );
      const read = (store: string) =>
        new Promise<unknown>((resolve, reject) => {
          const request = transaction.objectStore(store).get(projectId);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const [project, revision] = await Promise.all([
        read("metadata"),
        read("revisions"),
      ]);
      return {
        name: (project as { name: string }).name,
        revision: revision as number,
      };
    } finally {
      database.close();
    }
  }, id);
}

test("edits made while a navigation save is pending are flushed before leaving", async ({
  page,
}) => {
  await page.addInitScript(`{
    const delayed = new WeakSet();
    const completions = [];
    window.__delayNextNavigationSave = false;
    window.__navigationSavePending = false;
    window.__releaseNavigationSave = () => {
      window.__navigationSavePending = false;
      for (const complete of completions.splice(0)) complete();
    };
    const originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(value, ...rest) {
      if (this.name === 'metadata' && window.__delayNextNavigationSave) {
        window.__delayNextNavigationSave = false;
        delayed.add(this.transaction);
      }
      return originalPut.call(this, value, ...rest);
    };
    const originalAdd = IDBTransaction.prototype.addEventListener;
    IDBTransaction.prototype.addEventListener = function(type, listener, options) {
      const transaction = this;
      if (type === 'complete' && typeof listener === 'function') {
        return originalAdd.call(this, type, function(event) {
          if (delayed.has(transaction)) {
            window.__navigationSavePending = true;
            completions.push(() => listener.call(transaction, event));
          } else listener.call(transaction, event);
        }, options);
      }
      return originalAdd.call(this, type, listener, options);
    };
  }`);
  await page.goto("/");
  await page
    .getByRole("button", { name: "Explore a sample", exact: true })
    .click();
  await expect(page.getByLabel("Project name")).toBeVisible();
  const id = new URL(page.url()).searchParams.get("project")!;
  await page.evaluate("window.__delayNextNavigationSave = true");
  await page.getByLabel("Project name").fill("Before leaving");
  await page
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await page.waitForFunction("window.__navigationSavePending === true");
  await page.getByLabel("Project name").fill("Typed while leaving");
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Typed while leaving",
  );
  await expect(page).toHaveURL(new RegExp(`project=${id}`));
  await page.evaluate("window.__releaseNavigationSave()");
  await expect(
    page.getByRole("heading", { name: "Big ideas. Small clips." }),
  ).toBeVisible();
  expect((await savedSnapshot(page, id)).name).toBe("Typed while leaving");
  await page
    .getByRole("button", { name: "Open Typed while leaving", exact: true })
    .click();
  await expect(page.getByLabel("Project name")).toHaveValue(
    "Typed while leaving",
  );
});

test("leaving an unchanged stale tab does not write or conflict with another tab", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Explore a sample", exact: true })
    .click();
  await expect(page.getByLabel("Project name")).toBeVisible();
  const projectUrl = page.url();
  const id = new URL(projectUrl).searchParams.get("project")!;
  const other = await context.newPage();
  await other.goto(projectUrl);
  await expect(other.getByLabel("Project name")).toHaveValue(
    "A different kind of creative workflow",
  );
  await page.getByLabel("Project name").fill("Fresh from first tab");
  await expect
    .poll(async () => (await savedSnapshot(page, id)).name)
    .toBe("Fresh from first tab");
  const before = await savedSnapshot(page, id);
  await other
    .getByRole("button", { name: "Back to projects", exact: true })
    .click();
  await expect(
    other.getByRole("heading", { name: "Big ideas. Small clips." }),
  ).toBeVisible();
  expect(await savedSnapshot(other, id)).toEqual(before);
  await expect(
    other
      .getByRole("alert")
      .filter({ hasText: "This project changed in another tab" }),
  ).toHaveCount(0);
  await expect(
    other.getByRole("button", {
      name: "Open Fresh from first tab",
      exact: true,
    }),
  ).toBeVisible();
  await other.close();
});
