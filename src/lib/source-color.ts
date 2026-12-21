/** The color standard of standard-definition video. */
const BT601: VideoColorSpaceInit = {
  primaries: "smpte170m",
  transfer: "smpte170m",
  matrix: "smpte170m",
  fullRange: false,
};
const HD_HEIGHT = 720;

/**
 * Many videos never say which color standard they use. Browsers then play
 * standard definition as BT.601, and so does the preview, but the export
 * decoder is told BT.709 for every size, which shifts reds and greens.
 * Returns the standard to use instead, or undefined when nothing is missing.
 */
export function untaggedColorSpace(
  config: Pick<VideoDecoderConfig, "codec" | "colorSpace">,
  codedHeight: number,
): VideoColorSpaceInit | undefined {
  if (config.colorSpace?.matrix || codedHeight >= HD_HEIGHT) return;
  // A VP9 stream can name its standard even when the file does not. Its codec
  // string reads vp09.profile.level.depth.chroma.primaries.transfer.matrix.range
  // and is cut short when everything is BT.709.
  const [family, ...details] = config.codec.split(".");
  if (family === "vp09" && !["02", "05", "06"].includes(details[6])) return;
  return BT601;
}
