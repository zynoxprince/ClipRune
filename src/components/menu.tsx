"use client";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Check, type LucideIcon } from "lucide-react";
import { nextItem, placeMenu } from "@/lib/menu-moves";
import type { ShortcutId } from "@/lib/shortcuts";
import { ShortcutKeys } from "./shortcut-keys";
import styles from "./menu.module.css";

export type MenuItem = {
  label: string;
  Icon?: LucideIcon;
  /** What it is about, where its name does not say enough. */
  detail?: string;
  shortcut?: ShortcutId;
  /** One of several choices, and whether it is this one. */
  checked?: boolean;
  /** It is a choice of its own, which can be taken back here. */
  toggles?: boolean;
  disabled?: boolean;
  /** Something is gone afterwards. */
  removes?: boolean;
  run: () => void;
};
/** What belongs together. There is a line between two groups. */
export type MenuGroup = {
  title?: string;
  /** Whatever is not there right now is left out. */
  items: readonly (MenuItem | false | undefined)[];
};

const itemsOf = (menu: HTMLElement | null) => [
  ...(menu?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? []),
];

/**
 * A button with a list of things to do. What is needed now and then has its
 * name in there, instead of an icon that is always in sight.
 */
export function Menu({
  label,
  title = label,
  className = "icon-button",
  disabled,
  groups,
  children,
}: {
  /** What the button is called. */
  label: string;
  title?: string;
  className?: string;
  disabled?: boolean;
  groups: readonly MenuGroup[];
  /** What is seen of the button. */
  children: ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /**
   * Counts up while it is open. Browsers only tell once if it has been closed
   * and opened again right away, and it has to begin anew then, too.
   */
  const [opened, setOpened] = useState(0);
  const open = opened > 0;
  useLayoutEffect(() => {
    const menu = list.current;
    const box = button.current?.getBoundingClientRect();
    if (!opened || !menu || !box) return;
    const { offsetWidth: width, offsetHeight: height } = menu;
    const { left, top } = placeMenu(
      box,
      { width, height },
      { width: innerWidth, height: innerHeight },
    );
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    itemsOf(menu)[0]?.focus({ preventScroll: true });
    // It stays where it is, so it would be somewhere else than its button.
    const close = () => menu.hidePopover();
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close);
    };
  }, [opened]);

  function move(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Everything else on a keyboard is a shortcut for what is behind it.
    event.stopPropagation();
    if (event.key === "Tab") return list.current?.hidePopover();
    const items = itemsOf(list.current);
    const names = items.map((item) => item.textContent ?? "");
    const now = items.indexOf(document.activeElement as HTMLElement);
    const next = nextItem(names, now, event.key);
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  }
  if (!groups.some(({ items }) => items.some((item) => !!item))) return null;
  return (
    <>
      <button
        ref={button}
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={title}
        disabled={disabled}
        popoverTarget={id}
      >
        {children}
      </button>
      <div
        ref={list}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        className={styles.menu}
        onToggle={({ newState }) =>
          setOpened((count) => (newState === "open" ? count + 1 : 0))
        }
        onKeyDown={move}
      >
        {open &&
          groups.map(({ title, items }, group) => {
            const shown = items.filter((item) => !!item);
            if (!shown.length) return null;
            return (
              <div
                key={title ?? group}
                role="group"
                aria-label={title}
                className={styles.group}
              >
                {title && (
                  <p className={styles.title} aria-hidden="true">
                    {title}
                  </p>
                )}
                {shown.map((item) => (
                  <Item
                    key={item.label}
                    {...item}
                    onChoose={(isClick) => {
                      // The focus is back at the button before a dialog opens,
                      // which returns it to where it has been.
                      list.current?.hidePopover();
                      // After a click, the space bar should play the clip, and
                      // not press the button once more.
                      if (isClick) button.current?.blur();
                      item.run();
                    }}
                  />
                ))}
              </div>
            );
          })}
      </div>
    </>
  );
}

function Item({
  label,
  Icon,
  detail,
  shortcut,
  checked,
  toggles,
  disabled,
  removes,
  onChoose,
}: MenuItem & {
  /** Without a click, somebody has used the keyboard. */
  onChoose: (isClick: boolean) => void;
}) {
  const id = useId();
  return (
    <button
      role={
        checked === undefined
          ? "menuitem"
          : toggles
            ? "menuitemcheckbox"
            : "menuitemradio"
      }
      aria-checked={checked}
      aria-labelledby={`${id}name`}
      aria-describedby={detail && `${id}detail`}
      // One that is out of reach still has a name to read.
      aria-disabled={disabled || undefined}
      tabIndex={-1}
      className={`${styles.item} ${removes ? styles.removes : ""}`}
      onClick={({ detail }) => !disabled && onChoose(detail > 0)}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      <span>
        <span id={`${id}name`}>{label}</span>
        {detail && <small id={`${id}detail`}>{detail}</small>}
      </span>
      {checked && <Check size={15} aria-hidden="true" />}
      {shortcut && (
        <span className={styles.keys} aria-hidden="true">
          <ShortcutKeys id={shortcut} />
        </span>
      )}
    </button>
  );
}
