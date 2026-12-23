import { z } from "zod";
import { withSpellings, type KnownNames, type Spelling } from "./names";

const KEY = "cliprune:names";
const NONE: KnownNames = { names: [], spellings: [] };
const stored = z.object({
  names: z.array(z.string()),
  spellings: z.array(
    z.object({ said: z.string(), name: z.string(), isName: z.boolean() }),
  ),
});

/** The names that somebody uses in all of their videos, on this device. */
export function readNames(): KnownNames {
  try {
    const found = localStorage.getItem(KEY);
    return found ? stored.parse(JSON.parse(found)) : NONE;
  } catch {
    // There is no storage, or something in it that nobody can read.
    return NONE;
  }
}
/** Changes them. Another tab may have done so as well in the meantime. */
export function keepNames(change: (known: KnownNames) => KnownNames) {
  const known = change(readNames());
  try {
    if (known.names.length || known.spellings.length)
      localStorage.setItem(KEY, JSON.stringify(known));
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage they are forgotten with the tab, like everything else.
  }
  return known;
}

/** Remembers one more name, along with a way in which it was heard. */
export const learnName = (spelling: Spelling) =>
  keepNames((known) =>
    withSpellings(
      {
        ...known,
        names: known.names.includes(spelling.name)
          ? known.names
          : [...known.names, spelling.name],
      },
      [spelling],
    ),
  );
