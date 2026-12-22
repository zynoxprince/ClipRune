"use client";
import { useLayoutEffect, useSyncExternalStore } from "react";
import {
  chooseTheme,
  currentTheme,
  showTheme,
  subscribeTheme,
  type Theme,
} from "@/lib/theme";

const onServer = (): Theme => "light";

/** The colors of the interface, and a way to switch between light and dark. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, onServer);
  // Not `theme` itself: it is only a guess until the page has come alive.
  useLayoutEffect(showTheme, [theme]);
  const other: Theme = theme === "dark" ? "light" : "dark";
  return { theme, other, switchTheme: () => chooseTheme(other) };
}
export type ThemeSwitch = ReturnType<typeof useTheme>;
