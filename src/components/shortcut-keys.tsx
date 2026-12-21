"use client";
import { Fragment, useSyncExternalStore } from "react";
import {
  isAppleDevice,
  keyLabel,
  shortcutKeys,
  type ShortcutId,
} from "@/lib/shortcuts";
import styles from "./shortcuts.module.css";

const never = () => () => undefined;
/** The server cannot know the keyboard, so it renders the common labels. */
export const useAppleKeys = () =>
  useSyncExternalStore(never, isAppleDevice, () => false);

export function Keys({ keys }: { keys: readonly string[] }) {
  const apple = useAppleKeys();
  return (
    <span className={styles.keys}>
      {keys.map((key) => (
        <kbd key={key}>{keyLabel(key, apple)}</kbd>
      ))}
    </span>
  );
}

/** The first way to press a command, for menus and tooltips. */
export function ShortcutKeys({ id }: { id: ShortcutId }) {
  const keys = shortcutKeys(id);
  return keys ? <Keys keys={keys} /> : null;
}

/** Every way to press a command. */
export function AllKeys({ combos }: { combos: readonly string[][] }) {
  return (
    <span className={styles.combos}>
      {combos.map((keys, index) => (
        <Fragment key={keys.join()}>
          {index > 0 && <small>or</small>}
          <Keys keys={keys} />
        </Fragment>
      ))}
    </span>
  );
}

/** "Split clip (S)" for a button's tooltip. */
export function useShortcutHint() {
  const apple = useAppleKeys();
  return (label: string, id: ShortcutId) => {
    const keys = shortcutKeys(id)?.map((key) => keyLabel(key, apple));
    return keys ? `${label} (${keys.join(apple ? " " : "+")})` : label;
  };
}
