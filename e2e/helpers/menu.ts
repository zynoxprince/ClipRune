import type { Locator, Page } from "@playwright/test";

/** What is needed now and then is in one of these. */
export type MenuName =
  "Menu" | "More ways to export" | "More for clips" | "More for captions";

/** Opens a menu, and finds something in it by its name. */
export async function inMenu(
  page: Page,
  item: string,
  menu: MenuName = "Menu",
): Promise<Locator> {
  const list = page.getByRole("menu", { name: menu, exact: true });
  if (!(await list.isVisible()))
    await page.getByRole("button", { name: menu, exact: true }).click();
  const named = { name: item, exact: true };
  return list
    .getByRole("menuitem", named)
    .or(list.getByRole("menuitemradio", named))
    .or(list.getByRole("menuitemcheckbox", named));
}
/** Chooses something from a menu, which closes it again. */
export const fromMenu = async (page: Page, item: string, menu?: MenuName) =>
  (await inMenu(page, item, menu)).click();

/** Opens the dialog for a new project, which also takes links and backups. */
export const newProject = (page: Page) =>
  page
    .getByRole("button", { name: "New project", exact: true })
    // Whoever has no project yet sees more than a list.
    .or(page.getByRole("button", { name: "use a link or a project file" }))
    .click();

/** Opens a part of a dialog that stays closed until somebody needs it. */
export async function unfold(within: Page | Locator, title: string) {
  const summary = within.locator("details > summary", { hasText: title });
  const part = summary.locator("..");
  if ((await part.getAttribute("open")) === null) await summary.click();
}
