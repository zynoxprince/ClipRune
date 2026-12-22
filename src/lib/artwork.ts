import { loadDataPicture } from "./data-picture";
import { getPicture } from "./picture-registry";
import type { Project } from "./types";

type Titled = Pick<Project, "name" | "accent">;
/** The size of a picture that is drawn where a recording has none. */
export const PLAIN_ARTWORK = { width: 1080, height: 1080 } as const;

export const loadArtwork = (project: Pick<Project, "artwork" | "audioOnly">) =>
  loadDataPicture(
    project.audioOnly ? project.artwork : undefined,
    "Your cover art could not be read. Choose its file again under Layout.",
  );

/** What a recording without video shows, once that can be drawn. */
export function artworkOf(
  project: Titled & Pick<Project, "artwork">,
): ImageBitmap | HTMLCanvasElement | undefined {
  return project.artwork ? getPicture(project.artwork) : plainArtwork(project);
}

const drawn = new Map<string, HTMLCanvasElement>();
/** Clips can have accent colors of their own, but hardly this many at once. */
const KEPT = 6;
const unnamed = new WeakMap<object, HTMLCanvasElement>();
/** What to blur behind this picture: big letters would only leave stains. */
export const behindArtwork = <Picture extends object>(picture: Picture) =>
  unnamed.get(picture) ?? picture;

/** A cover made of the project's name and its accent color. */
function plainArtwork({ name, accent }: Titled): HTMLCanvasElement {
  const key = `${accent} ${name}`;
  const known = drawn.get(key);
  if (known) return known;
  const [ground, picture] = [0, 1].map(() =>
    Object.assign(document.createElement("canvas"), PLAIN_ARTWORK),
  );
  const [below, above] = [ground, picture].map((canvas) =>
    canvas.getContext("2d"),
  );
  if (below && above) {
    paintGround(below, accent);
    above.drawImage(ground, 0, 0);
    paintName(above, name.trim() || "Podcast");
  }
  unnamed.set(picture, ground);
  if (drawn.size >= KEPT) drawn.delete([...drawn.keys()][0]);
  drawn.set(key, picture);
  return picture;
}

/** This share of a color; the rest is black. */
function shade(hex: string, share: number, alpha = 1): string {
  const channels = [1, 3, 5].map((offset) =>
    Math.round(parseInt(hex.slice(offset, offset + 2), 16) * share),
  );
  return `rgba(${channels.join(", ")}, ${alpha})`;
}

function paintGround(ctx: CanvasRenderingContext2D, accent: string) {
  const { width, height } = PLAIN_ARTWORK;
  const ground = ctx.createLinearGradient(0, 0, width * 0.7, height);
  ground.addColorStop(0, shade(accent, 0.42));
  ground.addColorStop(1, shade(accent, 0.12));
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, width, height);
  // Rings like those that a sound makes.
  ctx.strokeStyle = accent;
  for (let ring = 0; ring < 9; ring++) {
    ctx.globalAlpha = 0.5 * (1 - ring / 9) ** 1.5;
    ctx.lineWidth = 14 - ring;
    ctx.beginPath();
    ctx.arc(width * 0.78, height * 0.24, 60 + ring * 74, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(width * 0.78, height * 0.24, 26, 0, Math.PI * 2);
  ctx.fill();
  const shadow = ctx.createLinearGradient(0, height * 0.35, 0, height);
  shadow.addColorStop(0, shade(accent, 0.07, 0));
  shadow.addColorStop(1, shade(accent, 0.07, 0.9));
  ctx.fillStyle = shadow;
  ctx.fillRect(0, height * 0.35, width, height * 0.65);
}

const MARGIN = 80;
/** The name as big as it fits, from the bottom up. */
function paintName(ctx: CanvasRenderingContext2D, name: string) {
  const { width, height } = PLAIN_ARTWORK;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  let size = 132;
  let lines: string[] = [];
  for (; size >= 44; size -= 8) {
    ctx.font = `800 ${size}px Arial, sans-serif`;
    lines = linesOf(
      name,
      (text) => ctx.measureText(text).width <= width - MARGIN * 2,
    );
    if (lines.length <= 4) break;
  }
  lines = lines.slice(0, 5);
  lines.forEach((line, index) =>
    ctx.fillText(
      line,
      MARGIN,
      height - MARGIN - (lines.length - 1 - index) * size * 1.12,
      width - MARGIN * 2,
    ),
  );
}
/** Breaks between words, and inside of those that are too long for a line. */
export function linesOf(text: string, fits: (text: string) => boolean) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (fits(line ? `${line} ${word}` : word)) {
      line = line ? `${line} ${word}` : word;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const letter of word) {
      if (line && !fits(line + letter)) {
        lines.push(line);
        line = "";
      }
      line += letter;
    }
  }
  if (line) lines.push(line);
  return lines;
}
