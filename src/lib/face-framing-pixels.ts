// CPU preprocessing; no canvas, media objects, or per-pixel allocations.
const MAX_DIMENSION = 8192;

function validateDimension(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_DIMENSION) {
    throw new RangeError(
      `${name} must be an integer from 1 through ${MAX_DIMENSION}`,
    );
  }
}

/**
 * Resize visible-rectangle RGBA into an existing destination buffer. Rotation is
 * clockwise, followed by a horizontal flip in presentation space. Output sizes
 * may account for non-square source pixels. Channels, including alpha, are
 * interpolated independently with pixel-center mapping and edge clamping.
 * Source and destination must have exact lengths and must not overlap.
 */
export function resizePresentedRgba(
  source: Uint8Array | Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  destination: Uint8ClampedArray,
  outputWidth: number,
  outputHeight: number,
  { rotation = 0, flip = false }: { rotation?: number; flip?: boolean } = {},
) {
  if (!(source instanceof Uint8Array || source instanceof Uint8ClampedArray)) {
    throw new TypeError("source must be a Uint8Array or Uint8ClampedArray");
  }
  if (!(destination instanceof Uint8ClampedArray)) {
    throw new TypeError("destination must be a Uint8ClampedArray");
  }
  validateDimension(sourceWidth, "sourceWidth");
  validateDimension(sourceHeight, "sourceHeight");
  validateDimension(outputWidth, "outputWidth");
  validateDimension(outputHeight, "outputHeight");
  if (source.length !== sourceWidth * sourceHeight * 4) {
    throw new RangeError(
      "source length must equal sourceWidth * sourceHeight * 4",
    );
  }
  if (destination.length !== outputWidth * outputHeight * 4) {
    throw new RangeError(
      "destination length must equal outputWidth * outputHeight * 4",
    );
  }
  if (
    rotation !== 0 &&
    rotation !== 90 &&
    rotation !== 180 &&
    rotation !== 270
  ) {
    throw new RangeError("rotation must be 0, 90, 180, or 270");
  }
  if (typeof flip !== "boolean") {
    throw new TypeError("flip must be a boolean");
  }
  if (
    source.buffer === destination.buffer &&
    source.byteOffset < destination.byteOffset + destination.byteLength &&
    destination.byteOffset < source.byteOffset + source.byteLength
  ) {
    throw new RangeError("source and destination buffers must not overlap");
  }

  const swapsAxes = rotation === 90 || rotation === 270;
  const presentedWidth = swapsAxes ? sourceHeight : sourceWidth;
  const presentedHeight = swapsAxes ? sourceWidth : sourceHeight;
  const scaleX = presentedWidth / outputWidth;
  const scaleY = presentedHeight / outputHeight;
  const maxX = sourceWidth - 1;
  const maxY = sourceHeight - 1;

  // Affine inverse: undo the presentation-space flip, then undo rotation.
  let xx = 1,
    xy = 0,
    yx = 0,
    yy = 1,
    offsetX = 0,
    offsetY = 0;
  if (rotation === 90) {
    xx = 0;
    xy = 1;
    yx = -1;
    yy = 0;
    offsetY = maxY;
  } else if (rotation === 180) {
    xx = -1;
    yy = -1;
    offsetX = maxX;
    offsetY = maxY;
  } else if (rotation === 270) {
    xx = 0;
    xy = -1;
    yx = 1;
    yy = 0;
    offsetX = maxX;
  }
  if (flip) {
    offsetX += xx * (presentedWidth - 1);
    offsetY += yx * (presentedWidth - 1);
    xx = -xx;
    yx = -yx;
  }

  let outputIndex = 0;
  for (let y = 0; y < outputHeight; y++) {
    const presentedY = (y + 0.5) * scaleY - 0.5;
    const rowX = xy * presentedY + offsetX;
    const rowY = yy * presentedY + offsetY;
    for (let x = 0; x < outputWidth; x++) {
      const presentedX = (x + 0.5) * scaleX - 0.5;
      const sourceX = Math.max(0, Math.min(maxX, xx * presentedX + rowX));
      const sourceY = Math.max(0, Math.min(maxY, yx * presentedX + rowY));
      const x0 = Math.floor(sourceX),
        y0 = Math.floor(sourceY);
      const x1 = Math.min(x0 + 1, maxX),
        y1 = Math.min(y0 + 1, maxY);
      const fractionX = sourceX - x0,
        fractionY = sourceY - y0;
      const topLeft = (y0 * sourceWidth + x0) * 4;
      const topRight = (y0 * sourceWidth + x1) * 4;
      const bottomLeft = (y1 * sourceWidth + x0) * 4;
      const bottomRight = (y1 * sourceWidth + x1) * 4;
      for (let channel = 0; channel < 4; channel++) {
        const top =
          source[topLeft + channel] +
          (source[topRight + channel] - source[topLeft + channel]) * fractionX;
        const bottom =
          source[bottomLeft + channel] +
          (source[bottomRight + channel] - source[bottomLeft + channel]) *
            fractionX;
        destination[outputIndex++] = top + (bottom - top) * fractionY;
      }
    }
  }
  return destination;
}
