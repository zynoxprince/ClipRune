import type { Input, Output } from "mediabunny";

/**
 * Join already-encoded segments end to end without re-encoding. Every segment
 * comes from the same encoder settings, so packets are copied as they are and
 * only their timestamps move. `durations` are the exact requested lengths.
 */
export async function concatSegments(
  segments: readonly Blob[],
  durations: readonly number[],
  format: "mp4" | "webm",
  signal: AbortSignal,
  maxOutputBytes: number,
): Promise<Blob> {
  if (!segments.length || segments.length !== durations.length)
    throw new Error("Nothing to join.");
  const bunny = await import("mediabunny");
  const inputs: Input[] = [];
  let output: Output | undefined;
  try {
    for (const blob of segments)
      inputs.push(
        new bunny.Input({
          source: new bunny.BlobSource(blob),
          formats: bunny.ALL_FORMATS.filter((f) => f !== bunny.HLS),
        }),
      );
    const tracks = await Promise.all(
      inputs.map(async (input) => ({
        video: await input.getPrimaryVideoTrack(),
        audio: await input.getPrimaryAudioTrack(),
      })),
    );
    const first = tracks[0];
    if (!first.video) throw new Error("A cut segment has no video.");
    if (tracks.some((t) => !t.video || !!t.audio !== !!first.audio))
      throw new Error("Cut segments do not match; try exporting again.");
    const videoCodec = first.video.codec;
    const audioCodec = first.audio?.codec;
    if (!videoCodec || (first.audio && !audioCodec))
      throw new Error("Could not read the encoded segments.");
    const target = new bunny.BufferTarget();
    output = new bunny.Output({
      format:
        format === "mp4"
          ? new bunny.Mp4OutputFormat({ fastStart: false })
          : new bunny.WebMOutputFormat(),
      target,
    });
    const videoSource = new bunny.EncodedVideoPacketSource(videoCodec);
    output.addVideoTrack(videoSource);
    const audioSource = audioCodec
      ? new bunny.EncodedAudioPacketSource(audioCodec)
      : undefined;
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();
    let offset = 0;
    for (let index = 0; index < segments.length; index++) {
      signal.throwIfAborted();
      const { video, audio } = tracks[index];
      const copy = async (
        track: NonNullable<typeof video> | NonNullable<typeof audio>,
        source: {
          add: (packet: never, meta?: never) => Promise<void>;
        },
        isFirst: boolean,
      ) => {
        const sink = new bunny.EncodedPacketSink(track);
        let metaPending = isFirst;
        let lastEnd = offset;
        for await (const packet of sink.packets()) {
          signal.throwIfAborted();
          const moved = packet.clone({ timestamp: packet.timestamp + offset });
          lastEnd = Math.max(lastEnd, moved.timestamp + moved.duration);
          if (metaPending) {
            metaPending = false;
            const decoderConfig = await track.getDecoderConfig();
            await source.add(moved as never, { decoderConfig } as never);
          } else await source.add(moved as never);
        }
        return lastEnd;
      };
      // The last encoded frame can end slightly after the requested length;
      // the next part must start after it so timestamps never overlap.
      const videoEnd = await copy(video!, videoSource as never, index === 0);
      if (audio && audioSource)
        await copy(audio, audioSource as never, index === 0);
      offset = Math.max(offset + durations[index], videoEnd);
    }
    await output.finalize();
    signal.throwIfAborted();
    if (!target.buffer?.byteLength)
      throw new Error("Joining the segments produced an empty video.");
    if (target.buffer.byteLength > maxOutputBytes)
      throw new Error("The joined video exceeds the export size limit.");
    return new Blob([target.buffer], { type: `video/${format}` });
  } finally {
    for (const input of inputs) if (!input.disposed) input.dispose();
    if (output && output.state !== "finalized" && output.state !== "finalizing")
      void output.cancel().catch(() => {});
  }
}
