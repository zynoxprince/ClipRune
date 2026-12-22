import { MAX_CHUNK_FRAMES, type AudioReader } from "./audio-reader";

/** Seconds of sound that are put together at a time. */
const STEP_SECONDS = 0.01;
/** How far sound may get from its picture, which nobody notices. */
const SLACK_SECONDS = 0.025;
/** The same if there is no other way to keep a sudden sound. */
const UTMOST_SLACK_SECONDS = 0.045;
/** How much has to be alike where two places are joined, in steps. */
const MATCHED_STEPS = 1.5;
/** What it is worth to get far with a jump, so that the next one is later. */
const PULL = 0.7;
/** Averages of this many samples show roughly where sound is alike. */
const COARSE = 6;
/** So many averages are about a millisecond, whose power shows sudden sounds. */
const GROUPS = 8;
const MOMENT = GROUPS * COARSE;
/** What it costs to lose a sudden sound, or to play it twice. */
const SUDDEN = 1.4;
/** So many times the power of what came before is not sudden yet. */
const RISE = 1.2;
/** Sound below this amplitude fits anywhere. */
const SILENCE = 1e-3;

/** How alike two pieces are, from their product and energies: at most 1. */
const likeness = (product: number, energy: number, samples: number) => {
  const silence = SILENCE ** 2 * samples;
  return (2 * product + silence) / (energy + silence);
};

/**
 * The same sound in less time, or in more, with voices as high as before. It
 * goes on as recorded for as long as possible, and then jumps to a place that
 * sounds alike, such as the next period of a vowel. A jump never leads over a
 * sudden sound, which would be lost, or back behind one, to play it twice.
 */
export function stretchAudio(source: AudioReader, speed: number): AudioReader {
  if (speed === 1) return source;
  const { sampleRate, numberOfChannels } = source.metadata;
  const step = Math.round(STEP_SECONDS * sampleRate);
  const slack = Math.round(SLACK_SECONDS * sampleRate);
  const utmost = Math.round(UTMOST_SLACK_SECONDS * sampleRate);
  const alike = COARSE * Math.round((MATCHED_STEPS * step) / COARSE);
  const forward = speed > 1 ? 1 : -1;
  const stepsAtOnce = Math.max(1, Math.floor(MAX_CHUNK_FRAMES / step));
  /** All that one step can reach, on top of a chunk that just arrived. */
  const reach = 2 * utmost + 2 * step + 2 * alike + 4 * MOMENT;
  const empty = (frames: number) =>
    Array.from({ length: numberOfChannels }, () => new Float32Array(frames));
  /** From 0 to 1 while one piece takes over from another. */
  const rise = Float32Array.from(
    { length: step },
    (_, at) => Math.sin(((at + 0.5) / step) * (Math.PI / 2)) ** 2,
  );

  return {
    metadata: source.metadata,
    async decode(consume, { onProgress } = {}) {
      /** The sound around the current place; it starts at frame `first`. */
      const held = empty(
        MOMENT * Math.ceil((2 * reach) / MOMENT) + MAX_CHUNK_FRAMES,
      );
      const rough = new Float32Array(Math.ceil(held[0].length / COARSE));
      const powers = new Float32Array(Math.ceil(held[0].length / MOMENT));
      let first = 0;
      let filled = 0;
      let averaged = 0;
      let measured = 0;
      let received = 0;
      /** Where the sound that is heard goes on. */
      let next = 0;
      let steps = 0;
      let made = empty(stepsAtOnce * step);
      let ready = 0;
      let written = 0;

      const add = (planes: Float32Array[] | null, frames: number) => {
        for (const [channel, plane] of held.entries())
          if (planes) plane.set(planes[channel], filled);
          else plane.fill(0, filled, filled + frames);
        filled += frames;
        for (; (averaged + 1) * COARSE <= filled; averaged++) {
          let sum = 0;
          for (const [channel, plane] of held.entries()) {
            // Sides that are each other's opposite must not cancel out.
            const weight = 1 / (1 + channel);
            for (let at = averaged * COARSE; at < (averaged + 1) * COARSE; at++)
              sum += weight * plane[at];
          }
          rough[averaged] = sum / COARSE;
        }
        for (; (measured + 1) * MOMENT <= filled; measured++) {
          let sum = 0;
          for (const plane of held)
            for (let at = measured * MOMENT; at < (measured + 1) * MOMENT; at++)
              sum += plane[at] ** 2;
          powers[measured] = sum / MOMENT;
        }
      };
      /** Forgets what no step needs any more. */
      const forget = () => {
        const oldest = Math.min(next, targetOf(steps) - slack) - alike - MOMENT;
        const moments = Math.floor((oldest - first) / MOMENT);
        if (moments <= 0) return;
        const frames = moments * MOMENT;
        for (const plane of held) plane.copyWithin(0, frames, filled);
        rough.copyWithin(0, frames / COARSE, averaged);
        powers.copyWithin(0, moments, measured);
        first += frames;
        filled -= frames;
        averaged -= frames / COARSE;
        measured -= moments;
      };
      /** The most power that a millisecond has, in a part of what is held. */
      const loudest = (from: number, to: number) => {
        let most = SILENCE ** 2;
        for (let at = Math.max(0, from); at < Math.min(measured, to); at++)
          most = Math.max(most, powers[at]);
        return most;
      };
      /**
       * How sudden the sound between two places is, which a jump ahead would
       * lose and a jump back repeat: from 0 to 1. What was as loud just
       * before, like the last period of a vowel, is nothing new.
       */
      const suddenBetween = (one: number, two: number) => {
        // From where one side starts to fade to where the other is there.
        const from = Math.floor((Math.min(one, two) + step / 4) / MOMENT);
        const to = Math.ceil((Math.max(one, two) + (3 * step) / 4) / MOMENT);
        const before = loudest(from - Math.ceil(alike / MOMENT), from);
        return Math.max(0, 1 - (RISE * before) / loudest(from, to));
      };
      const targetOf = (step_: number) => Math.round(step_ * step * speed);

      /** Where to go on from here, and how alike that sounds. */
      const choose = (target: number): [place: number, fit: number] => {
        const cost = (frame: number) =>
          (PULL * (1 - (forward * (frame - target)) / slack)) / 2;
        const away = Math.abs(next - target);
        let best = -Infinity;
        if (away <= slack) best = 1 - cost(next);
        else if (away <= utmost) best = -SUDDEN / 2;
        // Nothing can sound better than going on, so why look for it.
        if (best >= 1 - PULL / 20) return [next, 1];
        const here = Math.round((next - first) / COARSE);
        const count = alike / COARSE;
        let own = 0;
        for (let at = 0; at < count; at++) own += rough[here + at] ** 2;
        const from = Math.max(0, Math.ceil((target - slack - first) / COARSE));
        const to = Math.floor((target + slack - first) / COARSE);
        let other = 0;
        for (let at = 0; at < count; at++) other += rough[from + at] ** 2;
        let found = -1;
        let sudden = 0;
        for (let place = from; place <= to; place++) {
          if (place === from || place % GROUPS === 0)
            sudden = suddenBetween(next - first, place * COARSE);
          let product = 0;
          for (let at = 0; at < count; at++)
            product += rough[here + at] * rough[place + at];
          const score =
            likeness(product, own + other, count) -
            cost(first + place * COARSE) -
            SUDDEN * sudden;
          if (score > best) {
            best = score;
            found = place;
          }
          other += rough[place + count] ** 2 - rough[place] ** 2;
        }
        if (found < 0) return [next, 1];
        // Now with every sample, in the neighbourhood of that place.
        const start = next - first;
        const middle = start + (found - here) * COARSE;
        let place = middle;
        let fit = -Infinity;
        for (
          let candidate = Math.max(0, middle - COARSE);
          candidate <= middle + COARSE;
          candidate++
        ) {
          let product = 0;
          let energy = 0;
          for (const plane of held)
            for (let at = 0; at < alike; at++) {
              const one = plane[start + at];
              const two = plane[candidate + at];
              product += one * two;
              energy += one * one + two * two;
            }
          const own = likeness(product, energy, alike * numberOfChannels);
          if (own > fit) {
            fit = own;
            place = candidate;
          }
        }
        return [first + place, fit];
      };

      const flush = async (frames: number) => {
        if (!frames) return;
        const planes = made;
        made = empty(stepsAtOnce * step);
        ready = 0;
        await consume({
          startFrame: written,
          sampleRate,
          numberOfChannels,
          numberOfFrames: frames,
          planes:
            frames === planes[0].length
              ? planes
              : planes.map((plane) => plane.slice(0, frames)),
        });
        written += frames;
      };
      const makeStep = () => {
        const [place, fit] = steps ? choose(targetOf(steps)) : [next, 1];
        const old = next - first;
        const fresh = place - first;
        if (place === next)
          for (const [channel, plane] of held.entries())
            made[channel].set(plane.subarray(old, old + step), ready);
        else {
          const shared = Math.max(0, fit);
          for (let at = 0; at < step; at++) {
            const coming = rise[at];
            const going = 1 - coming;
            // Pieces that have little in common would get quiet between them.
            const level = Math.sqrt(
              coming ** 2 + going ** 2 + 2 * shared * coming * going,
            );
            for (const [channel, plane] of held.entries())
              made[channel][ready + at] =
                (going * plane[old + at] + coming * plane[fresh + at]) / level;
          }
        }
        next = place + step;
        ready += step;
        steps++;
        forget();
      };
      const full = () => ready === made[0].length;
      /** Whether everything is there that the next step may look at. */
      const known = () =>
        first + filled >=
        Math.max(next, targetOf(steps) + slack + COARSE) + alike + COARSE;

      await source.decode(
        async ({ planes, numberOfFrames }) => {
          add(planes, numberOfFrames);
          received += numberOfFrames;
          while (known()) {
            makeStep();
            if (full()) await flush(ready);
          }
        },
        { onProgress },
      );
      const total = Math.round(received / speed);
      while (written + ready < total) {
        while (!known()) add(null, COARSE * step);
        makeStep();
        if (full()) await flush(Math.min(ready, total - written));
      }
      await flush(total - written);
    },
  };
}
