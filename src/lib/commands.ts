import type { ShortcutId } from "./shortcuts";

/** Something the command palette can do. */
export type Command = {
  id: string;
  label: string;
  /** Heading it is listed under. */
  group: string;
  /** Other words people might look for, such as "resize" for the format. */
  keywords?: string;
  /** Shown beside the label, for example a clip's time. */
  detail?: string;
  shortcut?: ShortcutId;
  run: () => void;
};
type Searchable = Pick<Command, "label" | "group" | "keywords" | "detail">;

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** How well one typed word matches some text: 0 is not at all. */
function wordScore(text: string, word: string): number {
  const at = text.indexOf(word);
  if (at < 0) return 0;
  if (at === 0) return 4;
  return /[\p{L}\p{N}]/u.test(text[at - 1]) ? 1 : 3;
}

/**
 * Commands that contain every typed word, best matches first. Without a query
 * the list keeps its own order.
 */
export function searchCommands<T extends Searchable>(
  commands: readonly T[],
  query: string,
): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...commands];
  return commands
    .map((command, index) => {
      const label = fold(command.label);
      const extra = fold(
        `${command.keywords ?? ""} ${command.group} ${command.detail ?? ""}`,
      );
      let score = 0;
      for (const word of words) {
        // Matching what is on screen counts for more than a hidden keyword.
        const best = Math.max(
          wordScore(label, word) * 3,
          wordScore(extra, word),
        );
        if (!best) return { command, index, score: 0 };
        score += best;
      }
      return { command, index, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.command);
}
