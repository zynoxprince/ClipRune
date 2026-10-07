import type { CropKeyframe } from "./types";

export type FocusGeometry =
  | {
      travelX: number;
      travelY: number;
      sourceWidth?: never;
      sourceHeight?: never;
      outputWidth?: never;
      outputHeight?: never;
    }
  | {
      sourceWidth: number;
      sourceHeight: number;
      outputWidth: number;
      outputHeight: number;
      travelX?: never;
      travelY?: never;
    };

// Simplification for the existing piecewise smoothstep crop motion.
const MAX_POINTS = 200;
const ROUNDING_GUARD = 128 * Number.EPSILON;

function validatePoints(points: CropKeyframe[], name = "points") {
  if (!Array.isArray(points) || points.length > MAX_POINTS) {
    throw new RangeError(
      `${name} must be an array of at most ${MAX_POINTS} points`,
    );
  }
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    if (
      !point ||
      !Number.isFinite(point.time) ||
      point.time < 0 ||
      (i > 0 && point.time <= points[i - 1].time)
    ) {
      throw new RangeError(
        `${name} times must be finite, nonnegative, and strictly increasing`,
      );
    }
    if (
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y) ||
      point.x < 0 ||
      point.x > 100 ||
      point.y < 0 ||
      point.y > 100
    ) {
      throw new RangeError(
        `${name} positions must be finite percentages from 0 through 100`,
      );
    }
  }
}

function geometry(options: FocusGeometry) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError(
      "options must provide crop travel or source/output dimensions",
    );
  }
  const hasTravel =
    options.travelX !== undefined || options.travelY !== undefined;
  const hasDimensions =
    options.sourceWidth !== undefined ||
    options.sourceHeight !== undefined ||
    options.outputWidth !== undefined ||
    options.outputHeight !== undefined;
  if (hasTravel === hasDimensions) {
    throw new TypeError(
      "provide either travelX/travelY or all four source/output dimensions",
    );
  }
  if (hasTravel) {
    if (
      ![options.travelX!, options.travelY!].every(
        (value) => Number.isFinite(value) && value >= 0,
      )
    ) {
      throw new RangeError(
        "crop travel must be finite and nonnegative on both axes",
      );
    }
    return { travelX: options.travelX!, travelY: options.travelY! };
  }
  const { sourceWidth, sourceHeight, outputWidth, outputHeight } = options as {
    sourceWidth: number;
    sourceHeight: number;
    outputWidth: number;
    outputHeight: number;
  };
  if (
    ![sourceWidth, sourceHeight, outputWidth, outputHeight].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  ) {
    throw new RangeError(
      "source/output dimensions must be finite and positive",
    );
  }
  const scaleX = outputWidth / sourceWidth;
  const scaleY = outputHeight / sourceHeight;
  const scale = Math.max(scaleX, scaleY);
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new RangeError("dimension ratios exceed finite arithmetic range");
  }
  // The filled axis has exactly zero travel, avoiding roundoff-created motion.
  return scaleX >= scaleY
    ? { travelX: 0, travelY: Math.max(0, sourceHeight - outputHeight / scale) }
    : { travelX: Math.max(0, sourceWidth - outputWidth / scale), travelY: 0 };
}

function polynomial(c0: number, c1: number, c2: number, c3: number, u: number) {
  return ((c3 * u + c2) * u + c1) * u + c0;
}

function maximumAbsoluteCubic(c0: number, c1: number, c2: number, c3: number) {
  let maximum = Math.max(Math.abs(c0), Math.abs(c0 + c1 + c2 + c3));
  let a = 3 * c3,
    b = 2 * c2,
    c = c1;
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (scale === 0) return maximum;
  a /= scale;
  b /= scale;
  c /= scale;
  if (a === 0) {
    if (b !== 0) {
      const root = -c / b;
      if (root > 0 && root < 1)
        maximum = Math.max(maximum, Math.abs(polynomial(c0, c1, c2, c3, root)));
    }
    return maximum;
  }
  let discriminant = b * b - 4 * a * c;
  // A nearly repeated derivative root can round slightly below zero.
  if (
    discriminant < 0 &&
    discriminant >= -ROUNDING_GUARD * (b * b + Math.abs(4 * a * c))
  ) {
    discriminant = 0;
  }
  if (discriminant < 0) return maximum;
  const sqrt = Math.sqrt(discriminant);
  const q = -0.5 * (b + (b >= 0 ? sqrt : -sqrt));
  if (q === 0) return maximum; // The only root is zero, already checked.
  const first = q / a;
  const second = c / q;
  if (first > 0 && first < 1)
    maximum = Math.max(maximum, Math.abs(polynomial(c0, c1, c2, c3, first)));
  if (second > 0 && second < 1)
    maximum = Math.max(maximum, Math.abs(polynomial(c0, c1, c2, c3, second)));
  return maximum;
}

function intervalAxisError(
  start: number,
  end: number,
  originalStart: number,
  originalEnd: number,
  offset: number,
  span: number,
) {
  if (start === end && originalStart === start && originalEnd === start)
    return 0;
  // Use percentages normalized to [0,1], then convert errors to source pixels.
  start /= 100;
  end /= 100;
  originalStart /= 100;
  originalEnd /= 100;
  const delta = end - start;
  const originalDelta = originalEnd - originalStart;
  // Candidate smoothstep at offset + span*u minus original smoothstep at u.
  const c0 = start - originalStart + delta * offset * offset * (3 - 2 * offset);
  const c1 = 6 * delta * offset * (1 - offset) * span;
  const c2 = 3 * delta * (1 - 2 * offset) * span * span - 3 * originalDelta;
  const c3 = -2 * delta * span * span * span + 2 * originalDelta;
  const maximum = maximumAbsoluteCubic(c0, c1, c2, c3);
  // Reject marginal fits conservatively; never enlarge the requested budget.
  // This also covers coefficient/root evaluation roundoff. Both curves remain
  // inside [0,1], so a normalized error bound never needs to exceed one.
  const guard =
    ROUNDING_GUARD *
    (1 + Math.abs(c0) + Math.abs(c1) + Math.abs(c2) + Math.abs(c3));
  return Math.min(1, maximum + guard);
}

function segmentError(
  points: CropKeyframe[],
  first: number,
  last: number,
  travelX: number,
  travelY: number,
) {
  if (last === first + 1 || first === last) return { x: 0, y: 0, max: 0 };
  const start = points[first],
    end = points[last];
  const duration = end.time - start.time;
  let errorX = 0,
    errorY = 0;
  for (let index = first; index < last; index++) {
    const left = points[index],
      right = points[index + 1];
    const offset = (left.time - start.time) / duration;
    const span = (right.time - left.time) / duration;
    if (travelX > 0)
      errorX = Math.max(
        errorX,
        intervalAxisError(start.x, end.x, left.x, right.x, offset, span),
      );
    if (travelY > 0)
      errorY = Math.max(
        errorY,
        intervalAxisError(start.y, end.y, left.y, right.y, offset, span),
      );
  }
  errorX *= travelX;
  errorY *= travelY;
  return { x: errorX, y: errorY, max: Math.max(errorX, errorY) };
}

/**
 * Return a subset of the original CropKeyframe objects, keeping existing
 * smoothstep interpolation. Options contain tolerancePx >= 0 and either:
 *   { travelX, travelY }                         (source-pixel crop travel), or
 *   { sourceWidth, sourceHeight, outputWidth, outputHeight } (cover crop).
 * Optional mandatoryIndices is an array of original point indices.
 *
 * Error is bounded continuously, independently on each source-pixel axis
 * (L-infinity distance). Endpoints and both ends of every exact constant-position
 * run are mandatory. At each step choose the farthest fitting original endpoint
 * before the next mandatory point. This is greedy, not a minimum-point solver.
 * A tiny conservative floating-point guard may retain points at the tolerance
 * boundary. Zero tolerance removes only exactly unchanged rendered motion.
 */
export function simplifyFocusPoints(
  points: CropKeyframe[],
  options: FocusGeometry & { tolerancePx: number; mandatoryIndices?: number[] },
) {
  validatePoints(points);
  const { travelX, travelY } = geometry(options);
  const { tolerancePx } = options;
  if (!Number.isFinite(tolerancePx) || tolerancePx < 0) {
    throw new RangeError("tolerancePx must be finite and nonnegative");
  }
  const mandatoryIndices =
    options.mandatoryIndices === undefined ? [] : options.mandatoryIndices;
  if (!Array.isArray(mandatoryIndices))
    throw new TypeError("mandatoryIndices must be an array");
  const mandatory = new Uint8Array(points.length);
  for (const index of mandatoryIndices) {
    if (!Number.isInteger(index) || index < 0 || index >= points.length) {
      throw new RangeError(
        "mandatoryIndices must reference existing original points",
      );
    }
    mandatory[index] = 1;
  }
  if (points.length < 2) return points.slice();
  mandatory[0] = 1;
  mandatory[points.length - 1] = 1;
  for (let index = 0; index < points.length - 1;) {
    const first = index;
    while (
      index + 1 < points.length &&
      points[index].x === points[index + 1].x &&
      points[index].y === points[index + 1].y
    ) {
      index++;
    }
    if (index > first) {
      mandatory[first] = 1;
      mandatory[index] = 1;
    } else index++;
  }

  const result = [points[0]];
  let first = 0;
  for (let boundary = 1; boundary < points.length; boundary++) {
    if (!mandatory[boundary]) continue;
    while (first < boundary) {
      let chosen = first + 1;
      // Fits are not monotonic as the candidate endpoint moves forward.
      for (let candidate = boundary; candidate > first + 1; candidate--) {
        if (
          segmentError(points, first, candidate, travelX, travelY).max <=
          tolerancePx
        ) {
          chosen = candidate;
          break;
        }
      }
      result.push(points[chosen]);
      first = chosen;
    }
  }
  return result;
}

/**
 * Report continuous source-pixel error bounds {x, y, max} for a subset of an
 * original track. Same geometry options as simplifyFocusPoints, without needing
 * tolerancePx. The subset must preserve endpoint values and use original points'
 * exact time/x/y values; identical copied objects are accepted for JSON reports.
 */
export function measureFocusErrorPx(
  original: CropKeyframe[],
  subset: CropKeyframe[],
  options: FocusGeometry,
) {
  validatePoints(original, "original");
  validatePoints(subset, "subset");
  const { travelX, travelY } = geometry(options);
  if (!original.length) {
    if (subset.length)
      throw new RangeError("subset must be empty for an empty original");
    return { x: 0, y: 0, max: 0 };
  }
  if (
    !subset.length ||
    subset[0].time !== original[0].time ||
    subset.at(-1)?.time !== original.at(-1)?.time
  ) {
    throw new RangeError("subset must preserve both original endpoints");
  }
  let cursor = 0,
    previous = 0,
    errorX = 0,
    errorY = 0;
  for (let index = 0; index < subset.length; index++) {
    const point = subset[index];
    while (cursor < original.length && original[cursor].time < point.time)
      cursor++;
    const match = original[cursor];
    if (
      !match ||
      match.time !== point.time ||
      match.x !== point.x ||
      match.y !== point.y
    ) {
      throw new RangeError(
        "subset may only contain unchanged original point values",
      );
    }
    if (index > 0) {
      const error = segmentError(original, previous, cursor, travelX, travelY);
      errorX = Math.max(errorX, error.x);
      errorY = Math.max(errorY, error.y);
    }
    previous = cursor++;
  }
  return { x: errorX, y: errorY, max: Math.max(errorX, errorY) };
}
