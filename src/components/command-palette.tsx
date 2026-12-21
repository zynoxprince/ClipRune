"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { searchCommands, type Command } from "@/lib/commands";
import { ShortcutKeys } from "./shortcut-keys";
import styles from "./command-palette.module.css";

/** Enough to scroll through; typing narrows it down further. */
const MAX_RESULTS = 80;

/** Opens the search box below. On phones only its icon is shown. */
export function CommandButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="command-button"
      aria-label="Search commands"
      onClick={onClick}
    >
      <Search size={15} aria-hidden="true" />
      <span>Search commands</span>
      <ShortcutKeys id="palette" />
    </button>
  );
}

/** Search box for every command, clip, caption and project. */
export function CommandPalette({
  commands,
  searchCaptions,
  onClose,
}: {
  /** Everything available right now. */
  commands: () => readonly Command[];
  /** Matches found inside the transcript, added after the commands. */
  searchCaptions?: (query: string) => Command[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const typed = query.trim();
  const results = useMemo(
    () =>
      [
        ...searchCommands(commands(), typed),
        ...(typed.length > 1 && searchCaptions ? searchCaptions(typed) : []),
      ].slice(0, MAX_RESULTS),
    [commands, searchCaptions, typed],
  );
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active, results]);

  function choose(command: Command | undefined) {
    if (!command) return;
    // Close first: many commands open a dialog of their own.
    onClose();
    command.run();
  }
  const option = (command: Command, index: number) => (
    <div
      key={command.id}
      id={`${id}-${index}`}
      role="option"
      aria-selected={index === active}
      className={styles.option}
      onPointerMove={() => index !== active && setActive(index)}
      onClick={() => choose(command)}
    >
      <span>{command.label}</span>
      {(command.detail || typed) && (
        <small>{command.detail ?? command.group}</small>
      )}
      {command.shortcut && <ShortcutKeys id={command.shortcut} />}
    </div>
  );
  // Headings help while browsing; once typing, the best match comes first.
  const groups: { title: string; from: number; items: Command[] }[] = [];
  results.forEach((command, index) => {
    const last = groups.at(-1);
    if (last && last.title === command.group) last.items.push(command);
    else groups.push({ title: command.group, from: index, items: [command] });
  });
  return (
    <dialog
      ref={dialog}
      className={styles.palette}
      aria-label="Command menu"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className={styles.search}>
        <Search size={17} aria-hidden="true" />
        <input
          role="combobox"
          aria-label="Search commands, clips and captions"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={results.length ? `${id}-${active}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          placeholder="What would you like to do?"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            const step =
              event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (step && results.length) {
              event.preventDefault();
              setActive((active + step + results.length) % results.length);
            } else if (
              event.key === "Enter" &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              choose(results[active]);
            }
          }}
        />
      </div>
      <div
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label="Commands"
        className={styles.list}
      >
        {typed
          ? results.map(option)
          : groups.map((group) => (
              <div
                key={`${group.title}-${group.from}`}
                role="group"
                aria-labelledby={`${id}-g${group.from}`}
              >
                <div
                  id={`${id}-g${group.from}`}
                  role="presentation"
                  className={styles.heading}
                >
                  {group.title}
                </div>
                {group.items.map((command, index) =>
                  option(command, group.from + index),
                )}
              </div>
            ))}
      </div>
      {!results.length && (
        <p className={styles.empty}>Nothing matches “{typed}”.</p>
      )}
    </dialog>
  );
}
