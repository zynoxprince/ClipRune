import {
  sideBySide,
  sidePlace,
  type SideBySideRequest,
} from "../lib/side-by-side";

/** Two pictures at 30 frames a second should not make 60 of them. */
const SHORTEST_MS = 25;
/** A screen shows its shape by then, or it gets the usual one. */
const SHAPE_MS = 2_000;
const USUAL = { width: 16, height: 9 };

type Frames = ReadableStreamDefaultReader<VideoFrame>;
type Read = ReturnType<Frames["read"]>;

// One worker combines one screen with one camera; its owner terminates it.
self.onmessage = async ({ data }: MessageEvent<SideBySideRequest>) => {
  const screen = data.screen.getReader();
  const first = screen.read();
  const shape = await Promise.race([
    first.then(
      ({ value: frame }) =>
        frame && { width: frame.displayWidth, height: frame.displayHeight },
      () => undefined,
    ),
    new Promise<undefined>((resolve) => setTimeout(resolve, SHAPE_MS)),
  ]);
  const layout = sideBySide(shape ?? USUAL);
  const { width, height } = layout;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false })!;
  context.imageSmoothingQuality = "high";
  self.postMessage(layout);

  const output = data.output.getWriter();
  let last = -Infinity;
  const send = () => {
    const now = performance.now();
    // Whoever records it may be behind, and would only get further behind.
    if (now - last < SHORTEST_MS || (output.desiredSize ?? 0) <= 0) return;
    last = now;
    const frame = new VideoFrame(canvas, { timestamp: Math.round(now * 1000) });
    output.write(frame).catch(() => frame.close());
  };
  const follow = async (
    side: "screen" | "camera",
    frames: Frames,
    next: Read = frames.read(),
  ) => {
    for (;;) {
      const { done, value: frame } = await next;
      if (done) return;
      const size = { width: frame.displayWidth, height: frame.displayHeight };
      const place = sidePlace(side, size, layout);
      const { sx, sy, sw, sh, dx, dy, dw, dh, left, wide } = place;
      context.fillStyle = "#000";
      context.fillRect(left, 0, wide, height);
      context.drawImage(frame, sx, sy, sw, sh, dx, dy, dw, dh);
      frame.close();
      send();
      next = frames.read();
    }
  };
  // Without one of them, the other goes on.
  void follow("screen", screen, first).catch(() => {});
  void follow("camera", data.camera.getReader()).catch(() => {});
};
