/** Seconds moved by the arrow keys, and by J, L or Shift with an arrow. */
export const SMALL_STEP = 1;
export const LARGE_STEP = 5;
/** Exports run at 30 frames per second. */
export const FRAME_STEP = 1 / 30;

export type ShortcutId =
  | "play"
  | "back"
  | "forward"
  | "back-far"
  | "forward-far"
  | "previous-frame"
  | "next-frame"
  | "clip-start"
  | "clip-end"
  | "slower"
  | "faster"
  | "loop"
  | "mute"
  | "fullscreen"
  | "set-in"
  | "set-out"
  | "split"
  | "new-clip"
  | "duplicate"
  | "delete"
  | "add-text"
  | "add-sound"
  | "bleep"
  | "voice-over"
  | "chapter"
  | "previous-clip"
  | "next-clip"
  | "show-both"
  | "show-first"
  | "show-second"
  | "show-closer"
  | "zoom-in"
  | "zoom-out"
  | "zoom-clip"
  | "undo"
  | "redo"
  | "palette"
  | "shortcuts"
  | "export";

type Shortcut = {
  id: ShortcutId;
  label: string;
  /** One or more ways to press it; "Mod" is ⌘ on Apple devices, else Ctrl. */
  keys: string[][];
};
export const SHORTCUT_GROUPS: { title: string; items: Shortcut[] }[] = [
  {
    title: "Playback",
    items: [
      { id: "play", label: "Play or pause", keys: [["Space"], ["K"]] },
      { id: "back", label: "Back 1 second", keys: [["←"]] },
      { id: "forward", label: "Forward 1 second", keys: [["→"]] },
      {
        id: "back-far",
        label: "Back 5 seconds",
        keys: [["J"], ["Shift", "←"]],
      },
      {
        id: "forward-far",
        label: "Forward 5 seconds",
        keys: [["L"], ["Shift", "→"]],
      },
      { id: "previous-frame", label: "Previous frame", keys: [[","]] },
      { id: "next-frame", label: "Next frame", keys: [["."]] },
      { id: "clip-start", label: "Go to clip start", keys: [["Home"]] },
      { id: "clip-end", label: "Go to clip end", keys: [["End"]] },
      { id: "slower", label: "Play slower", keys: [["<"]] },
      { id: "faster", label: "Play faster", keys: [[">"]] },
      { id: "loop", label: "Repeat the clip", keys: [["R"]] },
      { id: "mute", label: "Mute or unmute", keys: [["M"]] },
      { id: "fullscreen", label: "Full-screen preview", keys: [["F"]] },
    ],
  },
  {
    title: "Clips",
    items: [
      { id: "set-in", label: "Start clip here", keys: [["I"]] },
      { id: "set-out", label: "End clip here", keys: [["O"]] },
      { id: "split", label: "Split clip here", keys: [["S"]] },
      { id: "add-text", label: "Add text here", keys: [["T"]] },
      { id: "add-sound", label: "Add the last used sound here", keys: [["W"]] },
      {
        id: "bleep",
        label: "Bleep the word here, or let it be heard",
        keys: [["B"]],
      },
      { id: "voice-over", label: "Record a voice-over", keys: [["V"]] },
      { id: "new-clip", label: "New clip", keys: [["N"]] },
      { id: "duplicate", label: "Duplicate clip", keys: [["D"]] },
      { id: "delete", label: "Delete clip", keys: [["Delete"]] },
      { id: "previous-clip", label: "Previous clip", keys: [["["]] },
      { id: "next-clip", label: "Next clip", keys: [["]"]] },
      { id: "export", label: "Export this clip", keys: [["E"]] },
    ],
  },
  {
    title: "From the playhead on",
    items: [
      {
        id: "show-closer",
        label: "Zoom in, or out again",
        keys: [["4"]],
      },
      {
        id: "show-both",
        label: "Show both views of a split screen",
        keys: [["1"]],
      },
      { id: "show-first", label: "Show only the first view", keys: [["2"]] },
      { id: "show-second", label: "Show only the second view", keys: [["3"]] },
      { id: "chapter", label: "Begin a chapter", keys: [["C"]] },
    ],
  },
  {
    title: "Workspace",
    items: [
      { id: "palette", label: "Find any command", keys: [["Mod", "K"]] },
      { id: "undo", label: "Undo", keys: [["Mod", "Z"]] },
      {
        id: "redo",
        label: "Redo",
        keys: [
          ["Mod", "Shift", "Z"],
          ["Mod", "Y"],
        ],
      },
      { id: "zoom-in", label: "Zoom timeline in", keys: [["+"]] },
      { id: "zoom-out", label: "Zoom timeline out", keys: [["-"]] },
      { id: "zoom-clip", label: "Fit clip or whole video", keys: [["Z"]] },
      { id: "shortcuts", label: "Show these shortcuts", keys: [["?"]] },
    ],
  },
];

/** What a mouse or trackpad does on the picture and the timeline. */
export const POINTER_TIPS: { label: string; keys: string[] }[] = [
  { label: "Move captions, the title or text", keys: ["Drag them"] },
  { label: "Aim the crop", keys: ["Drag the picture"] },
  { label: "Zoom in right there, or out again", keys: ["Double-click it"] },
  { label: "Zoom the picture or timeline", keys: ["Mod", "Scroll"] },
  { label: "Move along the timeline", keys: ["Shift", "Scroll"] },
];

const PLAIN: Record<string, ShortcutId> = {
  k: "play",
  j: "back-far",
  l: "forward-far",
  arrowleft: "back",
  arrowright: "forward",
  ",": "previous-frame",
  ".": "next-frame",
  "<": "slower",
  ">": "faster",
  home: "clip-start",
  end: "clip-end",
  r: "loop",
  m: "mute",
  f: "fullscreen",
  i: "set-in",
  o: "set-out",
  s: "split",
  t: "add-text",
  w: "add-sound",
  b: "bleep",
  v: "voice-over",
  c: "chapter",
  n: "new-clip",
  d: "duplicate",
  delete: "delete",
  backspace: "delete",
  "[": "previous-clip",
  "]": "next-clip",
  e: "export",
  "+": "zoom-in",
  "=": "zoom-in",
  "-": "zoom-out",
  z: "zoom-clip",
  "?": "shortcuts",
  1: "show-both",
  2: "show-first",
  3: "show-second",
  4: "show-closer",
};
type Keys = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

/** Which command a key press means. Letters follow the keyboard's layout. */
export function shortcutFor(event: Keys): ShortcutId | undefined {
  const key = event.key.toLowerCase();
  if (event.ctrlKey || event.metaKey) {
    // AltGr reports Ctrl + Alt while it types ordinary characters.
    if (event.altKey) return;
    if (key === "z") return event.shiftKey ? "redo" : "undo";
    if (key === "y" && !event.shiftKey) return "redo";
    if (key === "k" && !event.shiftKey) return "palette";
    return;
  }
  if (event.altKey) return;
  if (event.code === "Space" || key === " ") return "play";
  if (event.shiftKey) {
    if (key === "arrowleft") return "back-far";
    if (key === "arrowright") return "forward-far";
    // Shift is how many layouts type these; held with a letter it is not ours.
    if (key.length > 1 || /\p{L}/u.test(key)) return;
    return PLAIN[key];
  }
  // Without Shift, the keys of French digits type something else.
  return PLAIN[key] ?? PLAIN[/^Digit(\d)$/.exec(event.code)?.[1] ?? ""];
}

type Target = "text" | "choice" | "range" | "button" | "other";
/** What kind of control has the focus, and so which keys it needs itself. */
export function shortcutTarget(element: Element | null): Target {
  if (!element) return "other";
  const tag = element.tagName;
  if (tag === "TEXTAREA" || (element as HTMLElement).isContentEditable)
    return "text";
  if (tag === "SELECT") return "choice";
  if (tag === "INPUT") {
    const type = (element as HTMLInputElement).type;
    if (type === "range") return "range";
    if (["checkbox", "radio", "color", "button", "file"].includes(type))
      return "button";
    return "text";
  }
  if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return "button";
  return element.getAttribute("role") === "slider" ? "range" : "other";
}

const MOVES_RANGE: ReadonlySet<ShortcutId> = new Set([
  "back",
  "forward",
  "back-far",
  "forward-far",
  "clip-start",
  "clip-end",
]);
/** A focused control keeps the keys it handles; everything else is ours. */
export function shortcutAllowed(
  id: ShortcutId,
  target: Target,
  key: string,
): boolean {
  if (id === "palette") return true;
  if (target === "text" || target === "choice") return false;
  if (target === "button") return !(id === "play" && key === " ");
  if (target === "range") return !MOVES_RANGE.has(id);
  return true;
}

/** "Mod" as the person's own keyboard labels it. */
export const keyLabel = (key: string, apple: boolean) =>
  key === "Mod" ? (apple ? "⌘" : "Ctrl") : apple && key === "Shift" ? "⇧" : key;
export const isAppleDevice = () =>
  typeof navigator !== "undefined" &&
  /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
export const shortcutKeys = (id: ShortcutId): string[] | undefined =>
  SHORTCUT_GROUPS.flatMap((group) => group.items).find((item) => item.id === id)
    ?.keys[0];
