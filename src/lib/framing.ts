export type FrameRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
};
export function frameRect(
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
  mode: "fill" | "fit",
  cropX = 50,
  cropY = 50,
): FrameRect {
  if (mode === "fit") {
    const scale = Math.min(width / sourceWidth, height / sourceHeight);
    const dw = sourceWidth * scale,
      dh = sourceHeight * scale;
    return {
      sx: 0,
      sy: 0,
      sw: sourceWidth,
      sh: sourceHeight,
      dx: (width - dw) / 2,
      dy: (height - dh) / 2,
      dw,
      dh,
    };
  }
  const scale = Math.max(width / sourceWidth, height / sourceHeight),
    sw = width / scale,
    sh = height / scale;
  return {
    sx: ((sourceWidth - sw) * Math.max(0, Math.min(100, cropX))) / 100,
    sy: ((sourceHeight - sh) * Math.max(0, Math.min(100, cropY))) / 100,
    sw,
    sh,
    dx: 0,
    dy: 0,
    dw: width,
    dh: height,
  };
}
