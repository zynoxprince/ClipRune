/**
 * The bundled face model is tuned for faces that fill much of the frame. In a
 * wide shot of two people each face is under a tenth of the width, so we also
 * look through overlapping zoomed tiles and merge what they find.
 */
export type Rect = { x: number; y: number; w: number; h: number };
export type RawDetection = {
  box: Rect;
  confidence: number;
  /** Mouth centre in full-image pixels, when the model reports one. */
  mouth?: { x: number; y: number };
};

/** The whole frame first, then overlapping square tiles that cover it. */
export function tileRects(width: number, height: number): Rect[] {
  const tiles: Rect[] = [{ x: 0, y: 0, w: width, h: height }];
  const size = Math.max(32, Math.round(Math.min(width, height) * 0.67));
  const positions = (length: number) => {
    if (length <= size) return [0];
    const count = Math.ceil((length - size) / (size * 0.6)) + 1;
    return Array.from({ length: count }, (_, i) =>
      Math.round(((length - size) * i) / (count - 1)),
    );
  };
  for (const y of positions(height))
    for (const x of positions(width))
      tiles.push({ x, y, w: Math.min(size, width), h: Math.min(size, height) });
  return tiles;
}

function iou(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/** Greedy non-maximum suppression across tiles; best confidence wins. */
export function mergeDetections(
  detections: readonly RawDetection[],
  threshold = 0.3,
): RawDetection[] {
  const kept: RawDetection[] = [];
  for (const detection of [...detections].sort(
    (a, b) => b.confidence - a.confidence,
  )) {
    const cx = detection.box.x + detection.box.w / 2;
    const cy = detection.box.y + detection.box.h / 2;
    const duplicate = kept.some(
      (other) =>
        iou(detection.box, other.box) > threshold ||
        // A partial face cut by a tile edge sits inside the full detection.
        (cx > other.box.x &&
          cx < other.box.x + other.box.w &&
          cy > other.box.y &&
          cy < other.box.y + other.box.h),
    );
    if (!duplicate) kept.push(detection);
  }
  return kept;
}
