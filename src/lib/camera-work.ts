/** How many clips were looked at, and what that led to. */
export type CameraWork = {
  /** Clips that were to keep faces in the picture, and those that do. */
  faces: number;
  followed: number;
  /** Clips with a split screen, and those that switch between its views. */
  split: number;
  switched: number;
  /** Clips with one view, those that zoom in, and those that never rest. */
  alone: number;
  zoomed: number;
  restless: number;
};
type Done = Pick<CameraWork, "followed" | "switched" | "zoomed">;

/** What one clip does, and what several clips do. */
const DOES: Record<keyof Done, readonly [string, string]> = {
  followed: ["keeps people in the picture", "keep people in the picture"],
  switched: ["switches between its views", "switch between their views"],
  zoomed: [
    "zooms in where something happens",
    "zoom in where something happens",
  ],
};
const KINDS = Object.keys(DOES) as (keyof Done)[];

/** What has changed, in so many clips. */
export function describeWork(done: Done): string {
  const [first, ...others] = KINDS.filter((kind) => done[kind]);
  const say = (kind: keyof Done) => DOES[kind][done[kind] === 1 ? 0 : 1];
  const start = `${done[first] === 1 ? "One clip" : `${done[first]} clips`} ${say(first)}`;
  const [second] = others;
  // Clips with one view and with two of them are never the same.
  if (
    others.length === 1 &&
    first === "followed" &&
    done[second] === done[first]
  )
    return `${start} and ${say(second)} now.`;
  const rest = others.map(
    (kind, index) =>
      `${index === others.length - 1 ? "and " : ""}${done[kind] === 1 ? "one" : done[kind]} ${say(kind)}`,
  );
  return `${[`${start} now`, ...rest].join(", ")}.`;
}

/** What there is to say once all clips have been looked at, if anything. */
export function describeOutcome(
  work: CameraWork,
  {
    changed,
    asked,
  }: {
    changed: boolean;
    /** Somebody waits for it, and wants to hear about every outcome. */
    asked: boolean;
  },
): string | undefined {
  const { faces, followed, split, switched, alone, zoomed } = work;
  const done = followed + switched + zoomed > 0;
  if (changed && !done)
    return split
      ? "Nothing calls for another view anymore. Both are seen all the time."
      : "Nothing calls for a closer look anymore. It is seen as usual all the time.";
  const rest =
    followed < faces
      ? " Nobody was found in the others."
      : switched < split
        ? " Nothing calls for another view in the others."
        : zoomed < alone
          ? " Nothing calls for a closer look in the others."
          : "";
  if (changed) return `${describeWork(work)}${asked ? rest : ""}`;
  if (!asked || !(faces + split + alone)) return;
  return done ? `${alreadyFor(work)}${rest}` : nothingFor(work);
}

/** Why nothing has changed, for somebody who waited for it. */
function nothingFor({ split, alone, restless }: CameraWork): string {
  const one = split + alone === 1;
  if (split)
    return one
      ? "Nothing in this clip calls for another view. It stays as it is."
      : "Nothing in these clips calls for another view. They stay as they are.";
  if (!alone)
    return "Nobody was found in these clips. Their crop stays as it is.";
  if (restless === alone)
    return `${one ? "This picture never stands still, like that of a camera." : "These pictures never stand still, like those of a camera."} Zooming in by itself is for recorded screens.`;
  return one
    ? "Nothing in this clip calls for a closer look. It stays as it is."
    : "Nothing in these clips calls for a closer look. They stay as they are.";
}
function alreadyFor({ split, switched, zoomed }: CameraWork): string {
  if (switched)
    return split === 1
      ? "This clip switches between its views like that already."
      : "These clips switch between their views like that already.";
  if (zoomed)
    return zoomed === 1
      ? "This clip zooms in where something happens already."
      : "These clips zoom in where something happens already.";
  return "These clips keep people in the picture already.";
}
