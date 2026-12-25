export type Size = { width: number; height: number };

/** Rules are learned from squares of this many points of a rough picture, */
const COARSE = 2;
/** and from so many of these squares in every direction. */
const REACH = 3;
/** Differences in color that are smaller than this do not count as edges. */
const NOISE = 0.0003;
/** Everything up to the first share is background, and from the second a person. */
const [OUTSIDE, INSIDE] = [0.35, 0.85];
/** Red, green, blue and the share of a person, and all products of them. */
const FACTS = 14;
/** How much each color counts, what is added, and how far to trust in it. */
const RULE = 5;
/**
 * How much of the differences between shares colors have to explain: with less
 * than the first they are of no use, and from the second on they are right.
 */
const [USELESS, RIGHT] = [0.4, 0.8];

/**
 * A model only finds a rough outline of people, in a picture of a few hundred
 * points. Everywhere in it, this learns which colors belong to people there,
 * and then asks the same of every point of a bigger picture. So the outline
 * follows the edges that can be seen: a guided filter, as described by He, Sun
 * and Tang in 2010, with all three colors as its guide. In front of a wall that
 * has the color of a face, no edge can be seen, and the rough outline stays.
 */
export function createTracer(rough: Size, fine: Size) {
  const width = Math.floor(rough.width / COARSE);
  const height = Math.floor(rough.height / COARSE);
  const size = { width, height };
  const count = width * height;
  const facts = new Float32Array(count * FACTS);
  const means = new Float32Array(count * FACTS);
  const rules = new Float32Array(count * RULE);
  const smooth = new Float32Array(count * RULE);
  /** What is the same for all colors around a point: nobody, or somebody. */
  const sure = new Uint8Array(count);
  const columns = placesIn(width, fine.width);
  const rows = placesIn(height, fine.height);

  /** Learns from a rough picture, and the share of a person in its points. */
  function learn(picture: Uint8ClampedArray, shares: Float32Array) {
    for (let i = 0, to = 0; i < count; i++, to += FACTS) {
      const first =
        (Math.floor(i / width) * rough.width + (i % width)) * COARSE;
      let [r, g, b, p] = [0, 0, 0, 0];
      for (let part = 0; part < COARSE * COARSE; part++) {
        const at =
          first + Math.floor(part / COARSE) * rough.width + (part % COARSE);
        r += picture[at * 4];
        g += picture[at * 4 + 1];
        b += picture[at * 4 + 2];
        p += shares[at];
      }
      r /= 255 * COARSE * COARSE;
      g /= 255 * COARSE * COARSE;
      b /= 255 * COARSE * COARSE;
      p /= COARSE * COARSE;
      facts[to] = r;
      facts[to + 1] = g;
      facts[to + 2] = b;
      facts[to + 3] = p;
      facts[to + 4] = r * r;
      facts[to + 5] = r * g;
      facts[to + 6] = r * b;
      facts[to + 7] = g * g;
      facts[to + 8] = g * b;
      facts[to + 9] = b * b;
      facts[to + 10] = r * p;
      facts[to + 11] = g * p;
      facts[to + 12] = b * p;
      facts[to + 13] = p * p;
    }
    meansAround(facts, means, size, FACTS);
    for (let at = 0, to = 0; to < rules.length; at += FACTS, to += RULE) {
      const r = means[at];
      const g = means[at + 1];
      const b = means[at + 2];
      const p = means[at + 3];
      // How colors change together around this point, and with the shares.
      const rr = means[at + 4] - r * r + NOISE;
      const rg = means[at + 5] - r * g;
      const rb = means[at + 6] - r * b;
      const gg = means[at + 7] - g * g + NOISE;
      const gb = means[at + 8] - g * b;
      const bb = means[at + 9] - b * b + NOISE;
      const rp = means[at + 10] - r * p;
      const gp = means[at + 11] - g * p;
      const bp = means[at + 12] - b * p;
      const pp = means[at + 13] - p * p;
      // The best linear rule from colors to shares, by Cramer's rule.
      const irr = gg * bb - gb * gb;
      const irg = gb * rb - rg * bb;
      const irb = rg * gb - gg * rb;
      const igg = rr * bb - rb * rb;
      const igb = rb * rg - rr * gb;
      const ibb = rr * gg - rg * rg;
      const whole = 1 / (rr * irr + rg * irg + rb * irb);
      const red = (irr * rp + irg * gp + irb * bp) * whole;
      const green = (irg * rp + igg * gp + igb * bp) * whole;
      const blue = (irb * rp + igb * gp + ibb * bp) * whole;
      const explained = (red * rp + green * gp + blue * bp) / (pp + NEARLY);
      const part = (explained - USELESS) / (RIGHT - USELESS);
      const trust = part <= 0 ? 0 : part >= 1 ? 1 : part;
      rules[to] = red * trust;
      rules[to + 1] = green * trust;
      rules[to + 2] = blue * trust;
      rules[to + 3] = (p - red * r - green * g - blue * b) * trust;
      rules[to + 4] = trust;
    }
    meansAround(rules, smooth, size, RULE);
    for (let i = 0, at = 0; i < count; i++, at += RULE) {
      smooth[at + 3] += (1 - smooth[at + 4]) * facts[i * FACTS + 3];
      let least = smooth[at + 3];
      let most = least;
      for (let color = 0; color < 3; color++) {
        const weight = smooth[at + color];
        if (weight < 0) least += weight;
        else most += weight;
      }
      sure[i] = most <= OUTSIDE ? NOBODY : least >= INSIDE ? SOMEBODY : 0;
    }
  }

  /** Writes how much of each point is a person as its opacity. */
  function trace(picture: Uint8ClampedArray, mask: Uint8ClampedArray) {
    for (let y = 0; y < fine.height; y++) {
      const above = rows.cell[y] * width;
      const below = Math.min(above + width, count - width);
      const down = rows.share[y];
      const line = y * fine.width;
      for (let x = 0; x < fine.width;) {
        const left = columns.cell[x];
        const right = Math.min(left + 1, width - 1);
        const end = columns.end[left];
        const known =
          sure[above + left] &
          sure[above + right] &
          sure[below + left] &
          sure[below + right];
        if (known) {
          const opacity = known === SOMEBODY ? 255 : 0;
          for (; x < end; x++) mask[(line + x) * 4 + 3] = opacity;
          continue;
        }
        const [a, b, c, d] = [
          (above + left) * RULE,
          (above + right) * RULE,
          (below + left) * RULE,
          (below + right) * RULE,
        ];
        // Down the left side of this cell, and what changes across it.
        const red = mix(smooth[a], smooth[c], down);
        const green = mix(smooth[a + 1], smooth[c + 1], down);
        const blue = mix(smooth[a + 2], smooth[c + 2], down);
        const plus = mix(smooth[a + 3], smooth[c + 3], down);
        const reds = mix(smooth[b], smooth[d], down) - red;
        const greens = mix(smooth[b + 1], smooth[d + 1], down) - green;
        const blues = mix(smooth[b + 2], smooth[d + 2], down) - blue;
        const pluses = mix(smooth[b + 3], smooth[d + 3], down) - plus;
        for (; x < end; x++) {
          const at = (line + x) * 4;
          const across = columns.share[x];
          const share =
            ((red + reds * across) * picture[at] +
              (green + greens * across) * picture[at + 1] +
              (blue + blues * across) * picture[at + 2]) /
              255 +
            plus +
            pluses * across;
          mask[at + 3] = 255 * fromTo(share);
        }
      }
    }
  }
  return { learn, trace };
}
const [NOBODY, SOMEBODY] = [1, 2];
const mix = (one: number, other: number, share: number) =>
  one + (other - one) * share;
/** Keeps a division from being one by nothing. */
const NEARLY = 0.00001;
/** From nothing to all of it, without a hard edge at either end. */
function fromTo(share: number) {
  const part = (share - OUTSIDE) / (INSIDE - OUTSIDE);
  if (part <= 0) return 0;
  return part >= 1 ? 1 : part * part * (3 - 2 * part);
}

/** Between which points of a small row those of a bigger one are. */
function placesIn(small: number, big: number) {
  const cell = new Int32Array(big);
  const share = new Float32Array(big);
  /** For each cell, the first point of the big row that is behind it. */
  const end = new Int32Array(small);
  for (let i = 0; i < big; i++) {
    const place = ((i + 0.5) * small) / big - 0.5;
    const inside = Math.max(0, Math.min(small - 1, place));
    cell[i] = Math.floor(inside);
    share[i] = inside - cell[i];
    end[cell[i]] = i + 1;
  }
  return { cell, share, end };
}

/** Means over the squares around all points, cut off where the picture ends. */
function meansAround(
  from: Float32Array,
  to: Float32Array,
  { width, height }: Size,
  /** How many numbers there are for every point. */
  each: number,
) {
  const line = width * each;
  /** Of all rows that count for this one. */
  const sums = new Float64Array(line);
  const across = new Float64Array(each);
  const add = (row: number) => {
    for (let i = 0, at = row * line; i < line; i++, at++) sums[i] += from[at];
  };
  for (let y = 0; y < Math.min(REACH, height); y++) add(y);
  for (let y = 0; y < height; y++) {
    const [last, gone] = [y + REACH, y - REACH - 1];
    if (last < height) add(last);
    if (gone >= 0)
      for (let i = 0, at = gone * line; i < line; i++, at++)
        sums[i] -= from[at];
    const high = Math.min(height - 1, last) - Math.max(0, gone + 1) + 1;
    across.fill(0);
    for (let i = 0; i < Math.min(REACH, width) * each; i++)
      across[i % each] += sums[i];
    for (let x = 0; x < width; x++) {
      const [right, left] = [x + REACH, x - REACH - 1];
      const wide = Math.min(width - 1, right) - Math.max(0, left + 1) + 1;
      const share = 1 / (wide * high);
      const at = y * line + x * each;
      const comes = right < width ? right * each : -1;
      const goes = left >= 0 ? left * each : -1;
      for (let i = 0; i < each; i++) {
        let sum = across[i];
        if (comes >= 0) sum += sums[comes + i];
        if (goes >= 0) sum -= sums[goes + i];
        across[i] = sum;
        to[at + i] = sum * share;
      }
    }
  }
}
