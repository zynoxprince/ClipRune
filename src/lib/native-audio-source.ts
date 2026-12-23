import {
  Input,
  BlobSource,
  MP4,
  AudioSampleSink,
  EncodedPacketSink,
  type AudioSample,
  type EncodedPacket,
} from "mediabunny";
import { PacketClock, packetShape, packetFrames } from "./audio-packet-clock";
import {
  framesToRead,
  RUN_UP_SECONDS,
  WORTH_A_JUMP_SECONDS,
  type Stretches,
} from "./audio-stretches";
import { readMp4AudioPresentation } from "./mp4-presentation";
import { NoAudioError } from "./no-audio-error";
import { awaitWithSignal } from "./speech-channel";
import type { Mp4AudioPresentation } from "./mp4-presentation";

const MAX_BYTES = 100 * 1024 * 1024;
const MAX_DURATION = 1200;
const MAX_CHUNK_FRAMES = 4096;
/** Projects accept a copy of their video that is up to a second longer. */
const MAX_OVERHANG = 1;
const RATES = new Set([8000, 16000, 44100, 48000, 96000]);
export type NativeAudioChunk = {
  startFrame: number;
  sampleRate: number;
  numberOfChannels: number;
  numberOfFrames: number;
  planes: Float32Array[];
};
export type NativeAudioSourceOptions = {
  duration: number;
  signal?: AbortSignal;
  maxSourceBytes?: number;
  maxDurationSeconds?: number;
};
export type NativeAudioMetadata = {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  duration: number;
  totalFrames: number;
  trackId: number;
  presentation: Mp4AudioPresentation;
};
export type NativeAudioDecodeOptions = {
  startTime?: number;
  endTime?: number;
  /** What nobody will hear. Readers may leave it out. */
  skip?: Stretches;
  onProgress?: (progress: {
    sourceFrame: number;
    sampleRate: number;
    decodedSamples: number;
  }) => void;
};
export type NativeAudioDecodeStats = {
  startFrame: number;
  endFrame: number;
  outputFrames: number;
  chunks: number;
  insertedSilenceFrames: number;
  decodedSamples: number;
  closedSamples: number;
  maxChunkFrames: number;
  stoppedAtPresentationEnd: boolean;
  packetClock: { count: number; gapFrames: number; maxResidualFrames: number };
};
export type NativeAudioSource = {
  metadata: NativeAudioMetadata;
  decode: (
    onChunk: (chunk: NativeAudioChunk) => void | Promise<void>,
    options?: NativeAudioDecodeOptions,
  ) => Promise<NativeAudioDecodeStats>;
  dispose: () => void;
};
export class NativeAudioUnsupportedError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "NativeAudioUnsupportedError";
  }
}
function unsupported(code: string, message: string): never {
  throw new NativeAudioUnsupportedError(code, message);
}

/**
 * AAC-LC/MP4 source. Public Mediabunny APIs only; no model/UI code.
 * Preflight distinguishes ordinary unsupported codecs from unsafe MP4 timing.
 * Unsupported presentation is an error, not permission to discard edit semantics.
 * decode emits owned planar chunks on a dense integer SOURCE timeline; callbacks
 * must finish consuming a chunk before resolving. Where nobody listens, before
 * the requested range or in skipped stretches, decoding starts again shortly
 * before the next sound that is needed.
 */
export async function openNativeAudioSource(
  source: Blob,
  {
    duration,
    signal,
    maxSourceBytes = MAX_BYTES,
    maxDurationSeconds = MAX_DURATION,
  }: NativeAudioSourceOptions,
): Promise<NativeAudioSource> {
  if (
    !Number.isSafeInteger(maxSourceBytes) ||
    maxSourceBytes < 1 ||
    maxSourceBytes > 500 * 1024 * 1024 ||
    !Number.isFinite(maxDurationSeconds) ||
    maxDurationSeconds <= 0 ||
    maxDurationSeconds > 86400
  )
    throw new Error("Invalid native audio caller limits.");
  if (
    !(source instanceof Blob) ||
    source.size < 1 ||
    source.size > maxSourceBytes
  )
    throw new Error("Audio source exceeds its caller byte limit.");
  if (
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > maxDurationSeconds
  )
    throw new Error("Audio source exceeds its caller duration limit.");
  signal?.throwIfAborted();
  const controller = new AbortController();
  const ownedSignal = controller.signal;
  let input: Input | undefined;
  let sourceError: unknown;
  let closed = false;
  let state: "opening" | "ready" | "decoding" | "closed" = "opening";
  const closeInput = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", externalAbort);
    input?.dispose();
  };
  const externalAbort = () => {
    controller.abort(signal?.reason);
    closeInput();
  };
  signal?.addEventListener("abort", externalAbort, { once: true });
  const dispose = () => {
    if (!ownedSignal.aborted)
      controller.abort(
        new DOMException("Audio source disposed.", "AbortError"),
      );
    closeInput();
  };
  const check = () => {
    ownedSignal.throwIfAborted();
    if (sourceError) throw sourceError;
  };
  const guarded = async <T>(promise: Promise<T>): Promise<T> => {
    const value = await awaitWithSignal(promise, ownedSignal);
    check();
    return value;
  };
  try {
    // MP4-only excludes playlists and linked resources before format parsing.
    input = new Input({
      formats: [MP4],
      source: new BlobSource(source, {
        maxCacheSize: 8 * 1024 * 1024,
        handleUnhandledError(error) {
          sourceError = error;
          controller.abort(error);
          closeInput();
        },
      }),
    });
    if (signal?.aborted) externalAbort();
    check();
    if (!(await guarded(input.canRead())))
      unsupported(
        "container",
        "This source does not use the native MP4 audio path.",
      );
    const tracks = await guarded(input.getTracks());
    if (tracks.length > 64)
      throw new Error("Audio source has too many tracks.");
    const track = await guarded(input.getPrimaryAudioTrack());
    if (!track) throw new NoAudioError();
    const [
      codec,
      sampleRate,
      numberOfChannels,
      config,
      timeResolution,
      firstTimestamp,
    ] = await guarded(
      Promise.all([
        track.getCodec(),
        track.getSampleRate(),
        track.getNumberOfChannels(),
        track.getDecoderConfig(),
        track.getTimeResolution(),
        track.getFirstTimestamp(),
      ]),
    );
    if (codec !== "aac")
      unsupported(
        "codec",
        "This source does not use the native AAC audio path.",
      );
    if (
      !Number.isFinite(firstTimestamp) ||
      firstTimestamp < -maxDurationSeconds ||
      firstTimestamp > duration
    )
      throw new Error("Audio track has an invalid source timestamp.");
    const presentation = await guarded(
      readMp4AudioPresentation(source, {
        trackId: track.id,
        timeResolution,
        signal: ownedSignal,
        maxSourceBytes,
      }),
    );
    if (presentation.presentationEnd === null)
      throw new Error("The audio presentation endpoint is unknown.");
    const presentationEnd = presentation.presentationEnd;
    if (
      presentation.presentationEnd > duration + MAX_OVERHANG ||
      presentation.presentationStart >= presentation.presentationEnd ||
      (presentation.mediaDuration ?? 0) > maxDurationSeconds + 1
    )
      throw new Error(
        "Audio presentation does not fit the supplied source duration.",
      );
    const storedPresentationEnd =
      presentation.mediaDuration === null
        ? null
        : presentation.mediaDuration + presentation.mediaTimeOffset;
    const editTolerance =
      1 / presentation.movieTimescale + 1 / presentation.mediaTimescale;
    const requiresEditClipping =
      storedPresentationEnd === null
        ? presentation.hasEdit
        : presentationEnd + editTolerance < storedPresentationEnd;
    function compatibilityUnsupported(code: string, message: string): never {
      const timing =
        presentation.presentationStart > 0
          ? "offset"
          : requiresEditClipping
            ? "edit"
            : null;
      if (timing)
        throw new Error(
          `This source has an audio ${timing} that compatibility decoding cannot preserve. Re-encode it with continuous audio timing or use a browser with native AAC decoding.`,
        );
      return unsupported(code, message);
    }
    if (numberOfChannels !== 1 && numberOfChannels !== 2)
      compatibilityUnsupported(
        "channels",
        "Native audio currently supports mono or stereo.",
      );
    if (!RATES.has(sampleRate))
      compatibilityUnsupported(
        "sample-rate",
        "This audio sample rate is not enabled for native processing.",
      );
    if (
      !config ||
      config.codec !== "mp4a.40.2" ||
      config.sampleRate !== sampleRate ||
      config.numberOfChannels !== numberOfChannels ||
      (config.description?.byteLength ?? 0) > 1024 * 1024
    )
      compatibilityUnsupported(
        "codec-configuration",
        "This AAC configuration requires compatibility decoding.",
      );
    let shape;
    try {
      shape = packetShape(config);
    } catch (error) {
      compatibilityUnsupported(
        "packet-geometry",
        error instanceof Error
          ? error.message
          : "Unsupported AAC frame geometry.",
      );
    }
    if (!(await guarded(track.canDecode())))
      compatibilityUnsupported(
        "decoder",
        "This browser cannot decode AAC incrementally.",
      );
    const packetSink = new EncodedPacketSink(track);
    const firstPacket = await guarded(packetSink.getFirstPacket());
    if (!firstPacket)
      throw new Error("This source has no encoded audio packets.");
    packetFrames(firstPacket, shape);
    // Clock setup is also preflight; unsupported timing grids must not load a model.
    void new PacketClock(config, timeResolution);
    const metadata = {
      codec: "aac-lc",
      sampleRate,
      numberOfChannels,
      duration,
      totalFrames: Math.round(duration * sampleRate),
      trackId: track.id,
      presentation,
    };
    state = "ready";
    return {
      metadata,
      dispose,
      async decode(
        onChunk,
        { startTime = 0, endTime = duration, skip = [], onProgress } = {},
      ) {
        check();
        if (state !== "ready")
          throw new Error("This audio source supports one sequential decode.");
        if (
          typeof onChunk !== "function" ||
          (onProgress !== undefined && typeof onProgress !== "function") ||
          !Number.isFinite(startTime) ||
          !Number.isFinite(endTime) ||
          startTime < 0 ||
          endTime <= startTime ||
          endTime > duration
        )
          throw new Error(
            "A valid native audio range and consumer are required.",
          );
        state = "decoding";
        const startFrame = Math.round(startTime * sampleRate);
        const endFrame = Math.round(endTime * sampleRate);
        if (endFrame <= startFrame) {
          dispose();
          throw new Error(
            "The requested audio range contains no source frames.",
          );
        }
        let cursor = startFrame;
        const held: {
          samples: AsyncIterator<AudioSample> | null;
          sample: AudioSample | null;
        } = { samples: null, sample: null };
        const stats = {
          startFrame,
          endFrame,
          outputFrames: 0,
          chunks: 0,
          insertedSilenceFrames: 0,
          decodedSamples: 0,
          closedSamples: 0,
          maxChunkFrames: 0,
          stoppedAtPresentationEnd: false,
        };
        const packetClock = { count: 0, gapFrames: 0, maxResidualFrames: 0 };
        async function deliver(planes: Float32Array[], count: number) {
          check();
          const chunk = {
            startFrame: cursor,
            sampleRate,
            numberOfChannels,
            numberOfFrames: count,
            planes,
          };
          await guarded(Promise.resolve(onChunk(chunk)));
          cursor += count;
          stats.outputFrames += count;
          stats.chunks++;
          stats.maxChunkFrames = Math.max(stats.maxChunkFrames, count);
        }
        async function silence(until: number) {
          while (cursor < until) {
            const count = Math.min(MAX_CHUNK_FRAMES, until - cursor);
            const planes = Array.from(
              { length: numberOfChannels },
              () => new Float32Array(count),
            );
            await deliver(planes, count);
            stats.insertedSilenceFrames += count;
          }
        }
        /** The packet to start decoding from, if not from the very first. */
        async function packetNear(frame: number) {
          const from = frame / sampleRate - RUN_UP_SECONDS;
          return from - firstPacket!.timestamp > WORTH_A_JUMP_SECONDS
            ? guarded(packetSink.getKeyPacket(from, { verifyKeyPackets: true }))
            : null;
        }
        async function read(from: number, to: number) {
          const playStart = Math.max(
            from,
            Math.round(presentation.presentationStart * sampleRate),
          );
          const playEnd = Math.min(
            to,
            Math.round(presentationEnd * sampleRate),
          );
          cursor = from;
          stats.stoppedAtPresentationEnd = false;
          if (playStart < playEnd) {
            const near = await packetNear(playStart);
            const clock = new PacketClock(config!, timeResolution);
            const decodedBefore = stats.decodedSamples;
            let packet: EncodedPacket | null = near ?? firstPacket;
            await held.samples?.return?.();
            const samples = new AudioSampleSink(track!)
              .samples(near?.timestamp)
              [Symbol.asyncIterator]();
            held.samples = samples;
            while (true) {
              const pending = samples.next().then((result) => {
                if (!result.done) {
                  stats.decodedSamples++;
                  if (ownedSignal.aborted) {
                    result.value.close();
                    stats.closedSamples++;
                  } else {
                    // Claim ownership before cancellation can reject the await.
                    held.sample = result.value;
                  }
                }
                return result;
              });
              const result = await guarded(pending);
              if (result.done) break;
              try {
                const sample = held.sample!;
                if (
                  sample.sampleRate !== sampleRate ||
                  sample.numberOfChannels !== numberOfChannels ||
                  !Number.isFinite(sample.timestamp) ||
                  !Number.isSafeInteger(sample.numberOfFrames) ||
                  sample.numberOfFrames < 1 ||
                  sample.numberOfFrames > sampleRate * 2
                )
                  throw new Error("Decoded audio shape changed.");
                if (!packet)
                  throw new Error(
                    "Decoder produced more audio samples than packets.",
                  );
                const following: EncodedPacket | null = await guarded(
                  packetSink.getNextPacket(packet),
                );
                const mappedStart = clock.map(
                  packet,
                  sample,
                  following === null,
                );
                packet = following;
                onProgress?.({
                  sourceFrame: mappedStart,
                  sampleRate,
                  decodedSamples: stats.decodedSamples,
                });
                check();
                if (mappedStart >= playEnd) {
                  stats.stoppedAtPresentationEnd = true;
                  break;
                }
                let from = Math.max(mappedStart, playStart, cursor);
                const until = Math.min(
                  mappedStart + sample.numberOfFrames,
                  playEnd,
                );
                if (from >= until) continue;
                await silence(from);
                while (from < until) {
                  const count = Math.min(MAX_CHUNK_FRAMES, until - from);
                  const planes = [];
                  for (let channel = 0; channel < numberOfChannels; channel++) {
                    const plane = new Float32Array(count);
                    sample.copyTo(plane, {
                      planeIndex: channel,
                      format: "f32-planar",
                      frameOffset: from - mappedStart,
                      frameCount: count,
                    });
                    for (const value of plane)
                      if (!Number.isFinite(value))
                        throw new Error(
                          "Decoded audio contains non-finite values.",
                        );
                    planes.push(plane);
                  }
                  await deliver(planes, count);
                  from += count;
                }
                if (cursor >= playEnd) {
                  stats.stoppedAtPresentationEnd = true;
                  break;
                }
              } finally {
                held.sample!.close();
                held.sample = null;
                stats.closedSamples++;
              }
            }
            if (!stats.stoppedAtPresentationEnd && packet)
              throw new Error(
                "Decoder produced fewer samples than encoded packets.",
              );
            if (stats.decodedSamples === decodedBefore)
              throw new Error("This source has no decoded audio samples.");
            packetClock.count += clock.count;
            packetClock.gapFrames += clock.gapFrames;
            packetClock.maxResidualFrames = Math.max(
              packetClock.maxResidualFrames,
              clock.maxResidualFrames,
            );
          }
          await silence(to);
          check();
          if (cursor !== to)
            throw new Error(
              "Native audio did not reach the requested endpoint.",
            );
        }
        try {
          for (const [from, to] of framesToRead(
            [startFrame, endFrame],
            skip,
            sampleRate,
          ))
            await read(from, to);
          return { ...stats, packetClock };
        } catch (error) {
          throw ownedSignal.aborted
            ? ownedSignal.reason
            : (sourceError ?? error);
        } finally {
          state = "closed";
          if (held.sample) {
            held.sample.close();
            stats.closedSamples++;
            held.sample = null;
          }
          // Dispose first to interrupt decoder prefetch, then explicitly close iterator.
          closeInput();
          await held.samples?.return?.().catch(() => {});
        }
      },
    };
  } catch (error) {
    closeInput();
    throw ownedSignal.aborted ? ownedSignal.reason : (sourceError ?? error);
  }
}
