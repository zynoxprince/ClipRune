type Size = { width: number; height: number };
type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/** Pixels between a menu and its button, and the edges of the window. */
const GAP = 6;
const MARGIN = 8;

/**
 * Where a menu goes: below its button, or above it where there is more room.
 * It begins or ends with the button, whichever keeps it in the window.
 */
export function placeMenu(button: Box, menu: Size, window: Size) {
  const fits = button.left + menu.width <= window.width - MARGIN;
  const left = fits ? button.left : button.right - menu.width;
  const below = button.bottom + GAP;
  const above = button.top - GAP - menu.height;
  const top =
    below + menu.height <= window.height - MARGIN || above < MARGIN
      ? below
      : above;
  return {
    left: Math.max(MARGIN, Math.min(left, window.width - MARGIN - menu.width)),
    // One that is taller than the window can be scrolled from its beginning.
    top: Math.max(MARGIN, Math.min(top, window.height - MARGIN - menu.height)),
  };
}

/** Which item of a menu a key leads to, or none if it means something else. */
export function nextItem(
  names: readonly string[],
  now: number,
  key: string,
): number | undefined {
  const { length } = names;
  if (!length) return;
  if (key === "ArrowDown") return (now + 1) % length;
  if (key === "ArrowUp") return (now <= 0 ? length : now) - 1;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  // Letters go to the next name that begins with them.
  if ([...key].length !== 1 || key === " ") return;
  const typed = key.toLowerCase();
  const order = names.map((_, index) => (now + 1 + index) % length);
  return (
    order.find((index) => names[index].toLowerCase().startsWith(typed)) ??
    Math.max(0, now)
  );
}
