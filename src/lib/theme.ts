export type Theme = "light" | "dark";

/** What is behind everything, for the parts of a window that are not ours. */
export const THEME_COLORS: Record<Theme, string> = {
  light: "#f8f9f6",
  dark: "#121611",
};
const KEY = "cliprune:theme";
const DARK = "(prefers-color-scheme: dark)";

/**
 * Runs while the page is being read, before anything is painted, so that a
 * dark studio never starts with a white flash. Keep it like `currentTheme`.
 */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${KEY}")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("${DARK}").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;

const listeners = new Set<() => void>();
/** For browsers that do not let pages remember anything. */
let chosen: Theme | undefined;

const systemTheme = (): Theme => (matchMedia(DARK).matches ? "dark" : "light");
function savedTheme(): Theme | undefined {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === "light" || saved === "dark" ? saved : undefined;
  } catch {
    return chosen;
  }
}

/** The theme somebody chose, or else the one of their device. */
export const currentTheme = (): Theme => savedTheme() ?? systemTheme();

export function showTheme() {
  const theme = currentTheme();
  document.documentElement.dataset.theme = theme;
  for (const color of document.querySelectorAll('meta[name="theme-color"]'))
    color.setAttribute("content", THEME_COLORS[theme]);
}

/** Choosing what the device has means following it again. */
export function chooseTheme(theme: Theme) {
  chosen = theme === systemTheme() ? undefined : theme;
  try {
    if (chosen) localStorage.setItem(KEY, chosen);
    else localStorage.removeItem(KEY);
  } catch {
    /* It still lasts until the page is closed. */
  }
  for (const listener of listeners) listener();
}

/** Tells about choices here and in other tabs, and changes of the device. */
export function subscribeTheme(listener: () => void) {
  const system = matchMedia(DARK);
  listeners.add(listener);
  system.addEventListener("change", listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    system.removeEventListener("change", listener);
    window.removeEventListener("storage", listener);
  };
}
