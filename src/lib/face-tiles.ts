/**
 * The bundled face model is tuned for faces that fill much of the frame. In a
 * wide shot of two people each face is under a tenth of the width, so we also
 * look through overlapping zoomed tiles and merge what they find.
 */
export type Rect = { x: number; y: number; w: number; h: number };
export type RawDetection = { box: Rect; confidence: number };

/** The whole frame first, then overlapping square tiles that cover it. */
export function tileRects(width: number, height: number): Rect[] {
  const size = Math.max(32, Math.round(Math.min(width, height) * 0.67));
  return [
    { x: 0, y: 0, w: width, h: height },
    ...squares(width, height, size, 0.6),
  ];
}

/** Tiles for faces that are too small for the ones above. */
const SMALL_TILE = 0.35;
/** The model needs this many pixels of the video to tell a small face. */
const MIN_TILE = 200;
export function closerRects(width: number, height: number): Rect[] {
  const shortest = Math.min(width, height);
  const size = Math.round(Math.max(MIN_TILE, shortest * SMALL_TILE));
  return size > shortest / 2 ? [] : squares(width, height, size, 0.7);
}

/** Squares that cover a picture, each at most so much of its size further. */
function squares(width: number, height: number, size: number, step: number) {
  const positions = (length: number) => {
    if (length <= size) return [0];
    const count = Math.ceil((length - size) / (size * step)) + 1;
    return Array.from({ length: count }, (_, i) =>
      Math.round(((length - size) * i) / (count - 1)),
    );
  };
  return positions(height).flatMap((y) =>
    positions(width).map((x) => ({
      x,
      y,
      w: Math.min(size, width),
      h: Math.min(size, height),
    })),
  );
}

type Found = {
  x: number;
  y: number;
  width: number;
  height: number;
  confidence: number;
};

function iou(a: Found, b: Found) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.width * a.height + b.width * b.height - inter);
}

/** Greedy non-maximum suppression across tiles; best confidence wins. */
export function mergeDetections<Detection extends Found>(
  detections: readonly Detection[],
  threshold = 0.3,
): Detection[] {
  const kept: Detection[] = [];
  for (const detection of [...detections].sort(
    (a, b) => b.confidence - a.confidence,
  )) {
    const cx = detection.x + detection.width / 2;
    const cy = detection.y + detection.height / 2;
    const duplicate = kept.some(
      (other) =>
        iou(detection, other) > threshold ||
        // A partial face cut by a tile edge sits inside the full detection.
        (cx > other.x &&
          cx < other.x + other.width &&
          cy > other.y &&
          cy < other.y + other.height),
    );
    if (!duplicate) kept.push(detection);
  }
  return kept;
}
