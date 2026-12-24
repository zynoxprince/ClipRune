import { AT_ONCE, createDotProduct, type DotProduct } from "./dot-product";

export const OUTPUT_RATE = 16000;
export const MAX_RESAMPLER_INPUT_FRAMES = 4096;
/** Standard rates only, so that the number of filters stays bounded. */
export const SUPPORTED_RESAMPLER_RATES = Object.freeze([
  8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200,
  96000, 176400, 192000,
]);
const MAX_DURATION_SECONDS = 24 * 60 * 60;
const MAX_OUTPUT_FRAMES = MAX_DURATION_SECONDS * OUTPUT_RATE;

export type ResampledAudioChunk = {
  samples: Float32Array;
  sampleRate: typeof OUTPUT_RATE;
  startFrame: number;
};

export type ResamplerStats = {
  inputFrames: number;
  outputFrames: number;
  maxOutputChunk: number;
  inputFramesCopiedAtOnce: number;
  bufferBytes: number;
  phaseTableBytes: number;
};

export type Mono16kResamplerOptions = {
  onChunk: (chunk: ResampledAudioChunk) => void | Promise<void>;
  signal?: AbortSignal;
  chunkFrames?: number;
};

function besselI0(x: number) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 60; k++) {
    term *= (x * x) / (4 * k * k);
    sum += term;
    if (term < sum * 1e-16) break;
  }
  return sum;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

function abortable<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}

/**
 * Continuous centered Kaiser-windowed sinc on an absolute source-frame clock.
 * The reviewed rates and 24-hour bound keep outputFrame * sourceRate safely
 * integral, so rational phases never accumulate floating-point timing drift.
 * A fixed buffer spans packet boundaries; callbacks own their output arrays and
 * must resolve only when downstream consumption permits more audio.
 *
 * An hour at 48 kHz takes 22 billion multiplications, which was more work than
 * to decode it. So everything lies where that is quick, see `dot-product.ts`.
 */
export class Mono16kResampler {
  private readonly rate: number;
  private readonly onChunk: Mono16kResamplerOptions["onChunk"];
  private readonly signal?: AbortSignal;
  private readonly chunkFrames: number;
  private readonly radius: number;
  private readonly maxSourceFrames: number;
  /** How long a filter is. */
  private readonly taps: number;
  /** There is one for every so many sixteen-thousandths of a frame. */
  private readonly phaseStep: number;
  /** Which filters are there already. */
  private readonly phases: Uint8Array;
  /** All of the filters, and behind them the latest frames. */
  private readonly products: DotProduct;
  /** Where these frames begin there, and which one is the first. */
  private readonly buffer: number;
  private bufferedFrom: number;
  private readonly beta = 8.6;
  private readonly bessel = besselI0(this.beta);
  private readonly metrics: ResamplerStats;
  private inputFrame: number;
  private outputFrame = 0;
  private output: Float32Array;
  private used = 0;
  private lastEnd: number | null = null;
  private state: "idle" | "working" | "finished" | "failed" = "idle";
  private failure: unknown;
  private rejectFailure: (error: unknown) => void = () => {};
  private readonly interruption: Promise<never>;

  constructor(sourceRate: number, options: Mono16kResamplerOptions) {
    if (!SUPPORTED_RESAMPLER_RATES.includes(sourceRate))
      throw new Error(`Unreviewed audio sample rate ${sourceRate}.`);
    if (!options || typeof options.onChunk !== "function")
      throw new Error("A backpressured onChunk callback is required.");
    const { signal, chunkFrames = OUTPUT_RATE } = options;
    if (
      !Number.isInteger(chunkFrames) ||
      chunkFrames < 1 ||
      chunkFrames > OUTPUT_RATE
    )
      throw new Error("Output chunks must contain 1–16000 frames.");
    signal?.throwIfAborted();
    this.rate = sourceRate;
    this.onChunk = options.onChunk;
    this.signal = signal;
    this.chunkFrames = chunkFrames;
    this.radius =
      sourceRate === OUTPUT_RATE
        ? 0
        : Math.ceil(
            (192 * sourceRate) / (3 * Math.min(sourceRate, OUTPUT_RATE)),
          );
    this.maxSourceFrames = sourceRate * MAX_DURATION_SECONDS;
    this.taps = Math.ceil((2 * this.radius + 2) / AT_ONCE) * AT_ONCE;
    this.phaseStep = gcd(sourceRate, OUTPUT_RATE);
    this.phases = new Uint8Array(OUTPUT_RATE / this.phaseStep);
    this.buffer = this.phases.length * this.taps;
    // What a filter needs of them stays there when others come.
    const bufferFrames = this.taps + MAX_RESAMPLER_INPUT_FRAMES + AT_ONCE;
    this.products = createDotProduct(this.buffer + bufferFrames);
    this.inputFrame = -this.radius - 1;
    this.bufferedFrom = this.inputFrame;
    this.output = new Float32Array(chunkFrames);
    this.metrics = {
      inputFrames: 0,
      outputFrames: 0,
      maxOutputChunk: 0,
      inputFramesCopiedAtOnce: 0,
      bufferBytes: bufferFrames * Float32Array.BYTES_PER_ELEMENT,
      phaseTableBytes: 0,
    };
    this.interruption = new Promise<never>((_, reject) => {
      this.rejectFailure = reject;
    });
    // A terminal failure can precede the first downstream backpressure wait.
    void this.interruption.catch(() => {});
  }

  get stats(): ResamplerStats {
    return { ...this.metrics };
  }

  private check() {
    if (this.state === "failed") throw this.failure;
    this.signal?.throwIfAborted();
  }

  private fail(error: unknown) {
    if (this.state === "failed") return;
    this.state = "failed";
    this.failure = error;
    this.rejectFailure(error);
  }

  private async operation<T>(
    work: () => Promise<T>,
    finishing = false,
  ): Promise<T> {
    if (this.state === "failed") throw this.failure;
    if (this.state === "finished")
      throw new Error("This resampler has already finished.");
    if (this.state === "working") {
      const error = new Error(
        "Concurrent resampler add/finish calls are not allowed.",
      );
      this.fail(error);
      throw error;
    }
    this.state = "working";
    try {
      this.check();
      const result = await work();
      this.check();
      this.state = finishing ? "finished" : "idle";
      return result;
    } catch (error) {
      this.fail(this.signal?.aborted ? this.signal.reason : error);
      throw this.failure;
    }
  }

  /** Where the filter is for a moment so far behind a frame. */
  private filterFor(remainder: number): number {
    const phase = remainder / this.phaseStep;
    const at = phase * this.taps;
    if (this.phases[phase]) return at;
    this.phases[phase] = 1;
    const fraction = remainder / OUTPUT_RATE;
    const cutoff = (0.46875 * Math.min(this.rate, OUTPUT_RATE)) / this.rate;
    const values = new Float64Array(2 * this.radius + 2);
    let sum = 0;
    for (let k = -this.radius; k <= this.radius + 1; k++) {
      const distance = k - fraction;
      if (Math.abs(distance) > this.radius) continue;
      const sinc =
        distance === 0
          ? 2 * cutoff
          : Math.sin(2 * Math.PI * cutoff * distance) / (Math.PI * distance);
      const window =
        besselI0(
          this.beta * Math.sqrt(Math.max(0, 1 - (distance / this.radius) ** 2)),
        ) / this.bessel;
      const value = sinc * window;
      values[k + this.radius] = value;
      sum += value;
    }
    this.products.numbers.set(
      values.map((value) => value / sum),
      at,
    );
    this.metrics.phaseTableBytes += this.taps * Float32Array.BYTES_PER_ELEMENT;
    return at;
  }

  private async emit() {
    if (!this.used) return;
    this.check();
    const samples =
      this.used === this.output.length
        ? this.output
        : this.output.slice(0, this.used);
    const startFrame = this.outputFrame - this.used;
    this.metrics.maxOutputChunk = Math.max(
      this.metrics.maxOutputChunk,
      samples.length,
    );
    this.output = new Float32Array(this.chunkFrames);
    this.used = 0;
    const work = Promise.resolve(
      this.onChunk({ samples, sampleRate: OUTPUT_RATE, startFrame }),
    );
    await abortable(Promise.race([work, this.interruption]), this.signal);
    this.check();
  }

  private async feed(
    data: Float32Array | null,
    frames: number,
    outputLimit = MAX_OUTPUT_FRAMES,
  ) {
    const inputEnd = this.inputFrame + frames;
    if (
      !Number.isSafeInteger(frames) ||
      frames < 0 ||
      !Number.isSafeInteger(inputEnd) ||
      inputEnd > this.maxSourceFrames + this.radius + 2
    )
      throw new Error("Audio exceeds the bounded source-frame timeline.");
    for (let taken = 0, isFull = false; isFull || taken < frames;) {
      this.check();
      taken = this.run(data, taken, frames, outputLimit);
      isFull = this.used === this.output.length;
      if (isFull) await this.emit();
    }
  }

  /**
   * Takes frames, or silence, until there are no more of them or a chunk is
   * full. Returns how many of them it has taken by then.
   */
  private run(
    data: Float32Array | null,
    taken: number,
    frames: number,
    outputLimit: number,
  ): number {
    const { radius, taps, products, buffer, output } = this;
    const { numbers } = products;
    const ahead = radius ? radius + 1 : 0;
    const numerator = this.outputFrame * this.rate;
    let center = Math.floor(numerator / OUTPUT_RATE);
    let remainder = numerator % OUTPUT_RATE;
    const [step, rest] = [
      Math.floor(this.rate / OUTPUT_RATE),
      this.rate % OUTPUT_RATE,
    ];
    const first = this.used;
    const until = Math.min(
      output.length,
      first + outputLimit - this.outputFrame,
    );
    let used = first;
    let next = this.inputFrame;
    for (;;) {
      const origin = buffer - this.bufferedFrom;
      for (; used < until && center + ahead < next; used++) {
        const from = origin + center - radius;
        output[used] = radius
          ? products.of(this.filterFor(remainder), from, taps)
          : numbers[from];
        center += step;
        remainder += rest;
        if (remainder < OUTPUT_RATE) continue;
        remainder -= OUTPUT_RATE;
        center++;
      }
      if (taken === frames || used === output.length) break;
      // The very first frame comes a moment before anybody needs one.
      this.bufferedFrom = Math.min(next, center - radius);
      numbers.copyWithin(buffer, origin + this.bufferedFrom, origin + next);
      const more = Math.min(frames - taken, MAX_RESAMPLER_INPUT_FRAMES);
      const at = buffer + next - this.bufferedFrom;
      if (data) numbers.set(data.subarray(taken, taken + more), at);
      else numbers.fill(0, at, at + more);
      next += more;
      taken += more;
    }
    this.used = used;
    this.inputFrame = next;
    this.outputFrame += used - first;
    this.metrics.outputFrames = this.outputFrame;
    return taken;
  }

  /** Keep the input unchanged until this call resolves; await each operation. */
  add(mono: Float32Array, startFrame: number): Promise<void> {
    return this.operation(async () => {
      if (
        !(mono instanceof Float32Array) ||
        mono.length < 1 ||
        mono.length > MAX_RESAMPLER_INPUT_FRAMES
      )
        throw new Error(
          "Input chunks must contain 1–4096 Float32 audio frames.",
        );
      const endFrame = startFrame + mono.length;
      if (
        !Number.isSafeInteger(startFrame) ||
        !Number.isSafeInteger(endFrame) ||
        startFrame < -this.maxSourceFrames ||
        endFrame > this.maxSourceFrames
      )
        throw new Error(
          "Invalid sample timestamp; source frames must fit within 24 hours.",
        );
      if (this.lastEnd !== null && startFrame < this.lastEnd - 1)
        throw new Error(
          "Overlapping audio samples require an explicit mixing policy.",
        );
      for (let index = 0; index < mono.length; index++)
        if (!Number.isFinite(mono[index]))
          throw new Error("Audio samples must be finite.");
      this.lastEnd = endFrame;
      if (startFrame > this.inputFrame)
        await this.feed(null, startFrame - this.inputFrame);
      const skip = Math.max(0, this.inputFrame - startFrame);
      if (skip >= mono.length) return;
      const selected = mono.subarray(skip);
      this.metrics.inputFrames += selected.length;
      this.metrics.inputFramesCopiedAtOnce = Math.max(
        this.metrics.inputFramesCopiedAtOnce,
        mono.length,
      );
      await this.feed(selected, selected.length);
    });
  }

  /**
   * Pad to exactly round(duration * 16000) frames. Already delivered audio
   * cannot be retracted: clip decoded input to ceil(duration * sourceRate),
   * or round(duration * 16000) for the immediate 16 kHz identity path.
   */
  finish(duration: number): Promise<ResamplerStats> {
    return this.operation(async () => {
      const outputLimit = Math.round(duration * OUTPUT_RATE);
      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        duration > MAX_DURATION_SECONDS ||
        !Number.isSafeInteger(outputLimit) ||
        outputLimit <= 0
      )
        throw new Error(
          "A positive duration up to 24 hours containing at least one output frame is required.",
        );
      if (
        (this.lastEnd ?? 0) > Math.ceil(duration * this.rate) ||
        this.outputFrame > outputLimit
      )
        throw new Error("Decoded audio exceeded the supplied duration.");
      const neededInput =
        Math.ceil((outputLimit * this.rate) / OUTPUT_RATE) + this.radius + 2;
      await this.feed(
        null,
        Math.max(0, neededInput - this.inputFrame),
        outputLimit,
      );
      await this.emit();
      this.check();
      if (this.outputFrame !== outputLimit)
        throw new Error(
          "The resampler did not complete the requested duration.",
        );
      return this.stats;
    }, true);
  }
}
