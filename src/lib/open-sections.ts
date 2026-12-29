/**
 * The parts of the tools that can be folded away, and whether they are open
 * for somebody who has never touched them. What most people need is.
 */
const USUALLY_OPEN = {
  "captions.look": true,
  "captions.letters": false,
  "captions.emphasis": false,
  "captions.languages": false,
  "captions.speakers": false,
  "frame.card": true,
  "frame.focus": true,
  "frame.aim": false,
  "frame.scenes": false,
  "frame.source": false,
  "effects.look": true,
  "effects.adjust": false,
  "effects.behind": false,
  "effects.motion": false,
  "effects.between": false,
  "effects.wave": false,
  "effects.progress": false,
  "effects.brand": false,
  "sound.voices": true,
  "sound.music": false,
  "sound.effects": false,
  "sound.voice-over": false,
  "sound.bleeps": false,
  "sound.separate": false,
  "sound.fades": false,
  "tighten.words": true,
  "tighten.speed": false,
  "broll.ai": false,
  "post.cover": false,
} as const satisfies Record<string, boolean>;
export type SectionId = keyof typeof USUALLY_OPEN;
export const SECTION_IDS = Object.keys(USUALLY_OPEN) as SectionId[];

export const SECTIONS_KEY = "cliprune:open-sections";
const listeners = new Set<() => void>();
/** Those that somebody has opened or closed. */
let chosen: Partial<Record<SectionId, boolean>> | undefined;

function read(): Partial<Record<SectionId, boolean>> {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(SECTIONS_KEY) ?? "{}",
    );
    if (typeof stored !== "object" || !stored) return {};
    return Object.fromEntries(
      Object.entries(stored).filter(
        ([id, open]) => id in USUALLY_OPEN && typeof open === "boolean",
      ),
    );
  } catch {
    // Everybody can work with the usual ones.
    return {};
  }
}

export function isSectionOpen(id: SectionId): boolean {
  chosen ??= read();
  return chosen[id] ?? USUALLY_OPEN[id];
}
/** The same for a page that comes from the server, which knows nobody. */
export const isUsuallyOpen = (id: SectionId): boolean => USUALLY_OPEN[id];

export function openSection(id: SectionId, open = true) {
  if (isSectionOpen(id) === open) return;
  chosen = { ...chosen, [id]: open };
  try {
    localStorage.setItem(SECTIONS_KEY, JSON.stringify(chosen));
  } catch {
    /* It still lasts until the page is closed. */
  }
  for (const listener of listeners) listener();
}

export function subscribeSections(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
