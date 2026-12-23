import { listBrands } from "./storage";
import {
  isOwnStyle,
  ownStyle,
  STYLE_TEMPLATES,
  type Style,
} from "./style-templates";
import { applyStyle, changeShape } from "./text-sizes";
import type { Project } from "./types";

const KEY = "cliprune:starting-style";
/** What new projects look like until somebody chooses another style. */
export const USUAL_STYLE = STYLE_TEMPLATES[0].id;

/** Id of the style that new projects get in this browser. */
export function readStartingStyle(): string {
  try {
    return localStorage.getItem(KEY) || USUAL_STYLE;
  } catch {
    return USUAL_STYLE;
  }
}
export function keepStartingStyle(id: string) {
  try {
    if (id === USUAL_STYLE) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, id);
  } catch {
    // Without storage it is forgotten with the tab, like everything else.
  }
}

/** The style that new projects get, unless it is the usual one. */
export async function startingStyle(
  id = readStartingStyle(),
): Promise<Style | undefined> {
  if (id === USUAL_STYLE) return;
  const template = STYLE_TEMPLATES.find((style) => style.id === id);
  if (template) return template;
  const own = await listBrands().catch(() => []);
  return own.map(ownStyle).find((style) => style.id === id);
}

/** A new project in a style, and in the shape somebody saved that style in. */
export function startWith(project: Project, style: Style | undefined): Project {
  if (!style) return project;
  const { aspect } = style;
  const shaped =
    aspect && isOwnStyle(style) ? changeShape(project, aspect) : project;
  return applyStyle(shaped, style.style, aspect);
}
